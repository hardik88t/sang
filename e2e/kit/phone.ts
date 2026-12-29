// The Android app around a page, pretended: it answers what the page asks for, and says what a phone would say.
// The real one is tried on emulated phones: android/test.
import type { Page } from '@playwright/test';

type Asked = { call: string; args: Record<string, unknown> };
declare global {
  interface Window {
    asked: Asked[];
    tell: (event: string, data: unknown) => void;
  }
}

export class Phone {
  readonly #page: Page;
  private constructor(page: Page) {
    this.#page = page;
  }

  /** Before the page is opened. `answers`: what it says to a question, where nothing isn't enough. */
  static async around(page: Page, answers: Record<string, unknown> = {}): Promise<Phone> {
    const all = {
      'app.hello': { bridge: 1, app: '1', code: 1, webview: '143', sdk: 36, can: ['pip-room', 'update'] },
      'update.check': { state: 'none', required: false },
      'call.start': { out: 'speaker', mics: ['phone'], callMode: false },
      ...answers,
    };
    await page.addInitScript((answers: Record<string, unknown>) => {
      window.asked = [];
      const app = {
        onmessage: (_: { data: string }) => {},
        postMessage(text: string) {
          const { id, call, args } = JSON.parse(text);
          window.asked.push({ call, args });
          queueMicrotask(() =>
            app.onmessage({ data: JSON.stringify({ v: 1, id, ok: true, value: answers[call] ?? {} }) }),
          );
        },
      };
      window.tell = (event, data) => app.onmessage({ data: JSON.stringify({ v: 1, event, data }) });
      Object.assign(window, { sangNative: app });
    }, all);
    return new Phone(page);
  }

  tell(event: string, data: unknown): Promise<void> {
    return this.#page.evaluate(([name, value]) => window.tell(name as string, value), [event, data]);
  }

  /** What the page asked last of this kind. */
  asked(call: string): Promise<Record<string, unknown> | undefined> {
    return this.#page.evaluate((name) => window.asked.findLast((one) => one.call === name)?.args, call);
  }
}
