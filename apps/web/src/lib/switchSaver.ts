// Site switches show what was tapped at once and are saved behind it. One save
// is sent at a time, each with the newest values, so several quick taps end on
// the last one. If a save fails, everything not saved yet goes back.
export type Switches = Record<string, unknown>;

export function createSwitchSaver({ save, onDraft, onSaved, onFailed }: {
  save: (changed: Switches) => Promise<Switches | undefined>;
  /** What was tapped and isn't saved yet, by switch. */
  onDraft: (draft: Switches) => void;
  /** Everything is saved: the switches as the server has them. */
  onSaved: (now: Switches) => void;
  onFailed: (err: unknown, keys: string[]) => void;
}) {
  let draft: Switches = {};
  let waiting: Switches = {};
  let busy = false;

  async function run() {
    busy = true;
    let now: Switches = {};
    try {
      while (Object.keys(waiting).length) {
        const sent = waiting;
        waiting = {};
        now = { ...now, ...sent, ...(await save(sent)) };
      }
      draft = {};
      onSaved(now);
    } catch (err) {
      const keys = Object.keys(draft);
      draft = {};
      waiting = {};
      onFailed(err, keys);
    } finally {
      busy = false;
      onDraft(draft);
    }
  }

  return (key: string, value: unknown) => {
    draft = { ...draft, [key]: value };
    waiting = { ...waiting, [key]: value };
    onDraft(draft);
    if (!busy) void run();
  };
}
