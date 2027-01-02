// The reactions over the film. One plain element holds them all, apart from the page,
// so a hundred of them never draw the page again.
import type { ReactionSize } from '@sang/protocol/room';
import { createEffects, GLOWS, type Glow, isFetched } from './effects.ts';
import { besides, heldSize, shrunk } from './size.ts';
import { createStage, type StageHooks } from './stage.ts';

export interface HowBig {
  /** What it counts as in a run of them, and how big it is from a page that doesn't say `held`. */
  size: ReactionSize;
  /** How far it had grown when it was let go, from 0 to 1. */
  held?: number;
}
export interface Reaction extends HowBig {
  emoji: string;
  /** The person, the same on all of their devices. */
  from: string;
  name: string;
  /** Words for this screen alone, from Sang itself: they set nothing off, and stand this far along from 0 to 1. */
  note?: number;
}

export interface LayerSettings {
  /** Off: nothing at all shows. */
  reactions: boolean;
  /** The glow and the special effects. */
  effects: boolean;
  /** The film is small, in a corner: no special effects. */
  mini: boolean;
}

const LASTS_MS = 3_000;
/** Words take longer to read. */
const NOTE_LASTS_MS = 4_600;
/**
 * After a moment without a line, or while the page was busy, all that were sent meanwhile arrive in the same instant.
 * Side by side they'd go up as one row. So of those that come this close together each sets off after the one before.
 */
const TOGETHER_MS = 50;
const gap = () => 140 + Math.random() * 120;
/** And none later than this. */
const LATEST_MS = 1_800;
const MOST = 24;
const MOST_LIGHT = 6;
const LIGHT_MS = 60_000;
const GLOW_REST_MS = 1_200;
const GLOW_LASTS_MS = 1_450;
const GLOWS_AT_ONCE = 2;
const PATHS = ['', 'anim-drift', 'anim-arc', 'anim-wiggle'] as const;

const either = () => (Math.random() > 0.5 ? 1 : -1);
const layer = (host: HTMLElement, cls: string) => {
  const el = document.createElement('div');
  el.className = cls;
  return host.appendChild(el);
};

export class ReactionLayer {
  readonly #root: HTMLElement;
  readonly #glows: HTMLElement;
  readonly #floats: HTMLElement;
  readonly #stage: ReturnType<typeof createStage>;
  readonly #effects = createEffects();
  readonly #glowed: Partial<Record<Glow, number>> = {};
  #settings: LayerSettings = { reactions: true, effects: true, mini: false };
  #lightUntil = -Infinity;
  /** When the last one came, and how long it waited. */
  #last = { at: -Infinity, waited: 0 };

  /** `player`: the box around the film. */
  constructor(player: HTMLElement, hooks: StageHooks) {
    this.#root = layer(player, 'sang-moments');
    this.#root.setAttribute('aria-hidden', 'true');
    this.#glows = layer(this.#root, 'sang-moments-floats');
    this.#stage = createStage(layer(this.#root, 'sang-moments-stage'), hooks);
    this.#floats = layer(this.#root, 'sang-moments-floats');
  }

  set(settings: LayerSettings): void {
    this.#settings = settings;
    if (!settings.reactions || !settings.effects || settings.mini) this.#stage.stop();
    if (!settings.reactions) this.#floats.replaceChildren();
  }

  /** The device can't keep up with the film: for a minute, only a few floating ones. */
  light(): void {
    this.#lightUntil = performance.now() + LIGHT_MS;
    this.#stage.stop();
  }

  /** `people`: everyone in the room now, each once. */
  show(reaction: Reaction, people: readonly string[]): void {
    const { reactions, effects, mini } = this.#settings;
    // Out of sight nothing moves: they would all set off together once it's seen again.
    const asked = reaction.note !== undefined;
    if (!(reactions || asked) || document.visibilityState === 'hidden') return;
    const now = performance.now();
    const light = now < this.#lightUntil;
    if (effects && !light && !asked) {
      if (!mini) {
        if (isFetched(reaction.emoji)) void this.#stage.ready();
        const set = this.#effects({ ...reaction, at: now }, people);
        for (const effect of set) this.#stage.play(effect);
        if (reaction.size === 1 && !reaction.held && set.some((e) => e.kind === 'collect')) return; // in the bubble instead
      }
      this.#glow(GLOWS[reaction.emoji], now);
    }
    this.#float(reaction, light ? MOST_LIGHT : MOST, this.#wait(now));
  }

  dispose(): void {
    this.#stage.stop();
    this.#root.remove();
  }

  #wait(now: number): number {
    const next = now - this.#last.at < TOGETHER_MS ? this.#last.waited + gap() : 0;
    const waited = next < LATEST_MS ? next : Math.random() * LATEST_MS;
    this.#last = { at: now, waited };
    return waited;
  }

  #glow(kind: Glow | undefined, now: number): void {
    if (!kind || now - (this.#glowed[kind] ?? -Infinity) <= GLOW_REST_MS) return;
    this.#glowed[kind] = now;
    this.#glows.querySelector(`.fx-${kind}`)?.remove();
    while (this.#glows.childElementCount >= GLOWS_AT_ONCE) this.#glows.firstElementChild?.remove();
    const el = layer(this.#glows, `sang-fx fx-${kind}`);
    setTimeout(() => el.remove(), GLOW_LASTS_MS);
  }

  // Each tap is its own: they are never counted together into one.
  #float({ emoji, size, held, name, note }: Reaction, most: number, wait: number): void {
    while (this.#floats.childElementCount >= most) this.#floats.firstElementChild?.remove();
    const el = document.createElement('div');
    const path = PATHS[Math.floor(Math.random() * PATHS.length)] ?? '';
    el.className = `sang-float ${path}`;
    const { clientWidth, clientHeight } = this.#root;
    const small = shrunk(clientHeight);
    const px = held
      ? heldSize(held, clientHeight)
      : 30 * small * (size === 3 ? 3.4 : size === 2 ? 2 : 0.9 + Math.random() * 0.32);
    const big = size > 1 || Boolean(held);
    // Big ones keep to the sides, off the middle of the film.
    el.style.left = big ? `${besides(Math.random(), px, clientWidth)}px` : `${10 + Math.random() * 80}%`;
    if (note !== undefined) {
      el.classList.add('is-note');
      el.style.left = `${10 + note * 72}%`;
    }
    el.style.setProperty('--sway', `${either() * (12 + Math.random() * 22)}px`);
    el.style.setProperty('--tilt', `${either() * (6 + Math.random() * 12)}deg`);
    if (big) {
      // A big one stays in the picture, however small the player.
      el.style.setProperty('--seen', '0.7');
      el.style.setProperty('--rise', `${70 * small}px`);
      el.style.bottom = '6%';
    } else if (small < 1) el.style.setProperty('--rise', `${270 * small}px`);
    const picture = document.createElement('span');
    picture.className = 'sang-float-emoji';
    picture.style.fontSize = `${Math.round(px)}px`;
    picture.textContent = emoji;
    el.append(picture);
    if (name) {
      const who = document.createElement('span');
      who.className = 'sang-float-name';
      who.textContent = name;
      el.append(who);
    }
    if (wait) el.style.animationDelay = `${Math.round(wait)}ms`;
    this.#floats.append(el);
    setTimeout(() => el.remove(), (note === undefined ? LASTS_MS : NOTE_LASTS_MS) + wait);
  }
}
