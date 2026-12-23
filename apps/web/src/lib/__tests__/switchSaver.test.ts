import { describe, expect, it, vi } from 'vitest';
import { createSwitchSaver, type Switches } from '../switchSaver';

function setup() {
  const sent: { changed: Switches; ok: (v?: Switches) => void; fail: (e: Error) => void }[] = [];
  const onSaved = vi.fn();
  const onFailed = vi.fn();
  let draft: Switches = {};
  const set = createSwitchSaver({
    save: (changed) => new Promise((ok, fail) => { sent.push({ changed, ok: ok as (v?: Switches) => void, fail }); }),
    onDraft: (d) => { draft = d; }, onSaved, onFailed,
  });
  return { set, sent, onSaved, onFailed, draft: () => draft };
}
const settle = () => new Promise((r) => setTimeout(r));

describe('site switches', () => {
  it('shows a tap before it’s saved', () => {
    const s = setup();
    s.set('maxPeople', 7);
    expect(s.draft()).toEqual({ maxPeople: 7 });
    expect(s.onSaved).not.toHaveBeenCalled();
  });

  it('ends on the last of several quick taps, one save at a time', async () => {
    const s = setup();
    for (const n of [7, 6, 5]) s.set('maxPeople', n);
    s.set('chat', false);
    expect(s.sent.map((x) => x.changed)).toEqual([{ maxPeople: 7 }]);
    s.sent[0]!.ok({ maxPeople: 7, chat: true });
    await settle();
    expect(s.sent[1]!.changed).toEqual({ maxPeople: 5, chat: false });
    expect(s.draft().maxPeople).toBe(5);
    expect(s.onSaved).not.toHaveBeenCalled();
    s.sent[1]!.ok({ maxPeople: 5, chat: false });
    await settle();
    expect(s.onSaved).toHaveBeenCalledTimes(1);
    expect(s.onSaved).toHaveBeenCalledWith({ maxPeople: 5, chat: false });
    expect(s.draft()).toEqual({});
  });

  it('goes back when a save fails, and works again after', async () => {
    const s = setup();
    s.set('maxPeople', 7);
    s.set('maxPeople', 6);
    s.sent[0]!.fail(new Error('offline'));
    await settle();
    expect(s.draft()).toEqual({});
    expect(s.onFailed).toHaveBeenCalledWith(expect.any(Error), ['maxPeople']);
    expect(s.sent).toHaveLength(1);
    s.set('maxPeople', 7);
    s.sent[1]!.ok();
    await settle();
    expect(s.onSaved).toHaveBeenCalledWith({ maxPeople: 7 });
  });
});
