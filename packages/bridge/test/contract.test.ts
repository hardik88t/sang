import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { calls, events } from '../src/index.ts';

const examples = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../contract/${name}.json`, import.meta.url), 'utf8'));

// The app's tests read the same files (android/core BridgeTest.kt), so a change on one side alone turns red.
describe('the examples both sides of the bridge are held to', () => {
  const callExamples = examples<{ call: string; args: unknown; value: unknown }[]>('calls');
  const eventExamples = examples<{ event: string; data: unknown }[]>('events');

  test('name every call and every event', () => {
    expect(new Set(callExamples.map((e) => e.call))).toEqual(new Set(Object.keys(calls)));
    expect(new Set(eventExamples.map((e) => e.event))).toEqual(new Set(Object.keys(events)));
  });

  test.each(callExamples)('$call', ({ call, args, value }) => {
    const shape = calls[call as keyof typeof calls];
    // Equal, not only accepted: a field the page doesn't know would be dropped here.
    expect(shape.args.parse(args)).toEqual(args);
    expect(shape.value.parse(value)).toEqual(value);
  });

  test.each(eventExamples)('$event', ({ event, data }) => {
    expect(events[event as keyof typeof events].parse(data)).toEqual(data);
  });
});
