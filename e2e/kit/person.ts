// Somebody with an account, a browser and a connection of their own.
import type { BrowserContext, Page } from '@playwright/test';
import { type Route, type RouteInput, type RouteOutput, routes } from '@sang/protocol';
import { SANG } from './beta.ts';
import type { Line } from './line.ts';

export class Person {
  readonly name: string;
  readonly password = 'only for tests';
  readonly context: BrowserContext;
  readonly page: Page;
  readonly line: Line;

  constructor(name: string, context: BrowserContext, page: Page, line: Line) {
    this.name = name;
    this.context = context;
    this.page = page;
    this.line = line;
  }

  async signIn(role: 'admin' | 'user' = 'user'): Promise<void> {
    await this.#ask('POST', '/api/dev/sign-in', { username: this.name, role });
  }

  /** Has an account, and isn't signed in. */
  async signUp(): Promise<void> {
    await this.#ask('POST', '/api/dev/sign-in', { username: this.name, password: this.password });
    await this.context.clearCookies();
  }

  /** Calls the server as this person's page would. For getting ready; what a test is about goes through the page. */
  async call<R extends Route>(route: R, input: RouteInput<R>): Promise<RouteOutput<R>> {
    const rest: Record<string, unknown> = { ...(input as object) };
    const path = route.path.replaceAll(/:(\w+)/g, (_all, name: string) => {
      const value = String(rest[name]);
      delete rest[name];
      return encodeURIComponent(value);
    });
    const written = route.method !== 'GET' && route.method !== 'DELETE';
    const more = written ? '' : new URLSearchParams(rest as Record<string, string>).toString();
    return (await this.#ask(
      route.method,
      more ? `${path}?${more}` : path,
      route.in && written ? rest : undefined,
    )) as RouteOutput<R>;
  }

  makeRoom(name = 'Film night'): Promise<{ id: string }> {
    return this.call(routes.rooms.create, { name });
  }

  async open(path: string): Promise<void> {
    await this.page.goto(`https://${SANG}${path}`);
  }

  async #ask(method: string, path: string, data?: unknown): Promise<unknown> {
    const answer = await this.context.request.fetch(`https://${SANG}${path}`, {
      method,
      headers: { origin: `https://${SANG}` },
      ...(data !== undefined && { data }),
    });
    if (!answer.ok()) throw new Error(`${method} ${path}: ${answer.status()} ${await answer.text()}`);
    return answer.status() === 204 ? undefined : answer.json();
  }
}
