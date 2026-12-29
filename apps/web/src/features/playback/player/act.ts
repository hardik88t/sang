import { type Engine, type PlaybackClient, positionAt } from '@sang/sync';
import type { PlayerCommand } from './state.ts';

/** What a person does with the film, as the room is told. `live`: it can't be jumped in. */
export function createAct({ client, engine, live }: { client: PlaybackClient; engine: Engine; live(): boolean }) {
  function act(cmd: PlayerCommand) {
    const v = client.view();
    if (!v || !client.film()) return;
    switch (cmd.do) {
      case 'toggle':
        if (v.hold) act({ do: 'release' });
        else act({ do: v.playing && !v.over && !engine.pausedHere() ? 'pause' : 'play' });
        return;
      case 'by':
        act({ do: 'seek', to: positionAt(v, client.clock.now(), v.length) + cmd.secs });
        return;
      case 'play':
        if (engine.pausedHere()) engine.pauseHere(false);
        if (!v.playing || v.over || v.hold || cmd.from !== undefined) client.press(cmd);
        break;
      case 'seek':
        if (live()) return;
        client.press({ do: 'seek', to: Math.max(0, Math.min(cmd.to, v.length ?? Number.POSITIVE_INFINITY)) });
        break;
      case 'next':
        client.ask({ do: 'next' });
        break;
      default:
        client.press(cmd);
    }
    engine.look();
  }
  return act;
}
