// The smallest room that can hold a call, for the browser tests.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import type { CallToServer, Signal } from '../src/wire';
import { callAway, callLeft, callMessage, callRules, NO_CALL, readCallMessage, seatsMessage, type CallRules, type Step } from '../src/server';

export function startRoom(rules: CallRules = { on: true, max: 4 }, pass: ((data: Signal) => Promise<Signal>) | null = null) {
  const people = new Map<string, { name: string; resume: string; ws: WebSocket | null }>();
  const lines: string[] = [];
  let call = NO_CALL;
  let n = 0;
  const send = (id: string, msg: unknown) => people.get(id)?.ws?.send(JSON.stringify(msg));
  const apply = (step: Step, before = '') => {
    if (step.say) lines.push(before + step.say);
    for (const { to, msg } of step.send ?? []) send(to, msg);
    if (step.call === call) return;
    call = step.call;
    for (const id of people.keys()) send(id, seatsMessage(call, rules));
  };
  // Setup goes by the wire, one after the other, when there is one.
  let passing: Promise<unknown> = Promise.resolve();
  const receive = (me: string, msg: CallToServer) => {
    const step = (m: CallToServer) => apply(callMessage(call, { id: me, name: nameOf(me) }, m, rules, nameOf));
    if (msg.type !== 'call.signal' || !pass) step(msg);
    else passing = passing.then(async () => step({ ...msg, data: await pass(msg.data) }));
  };
  const nameOf = (id: string) => people.get(id)?.name ?? '';
  const wss = new WebSocketServer({ port: 0 });
  wss.on('connection', (ws) => {
    let me = '';
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as { type: string; name: string; resume: string };
      if (msg.type === 'hello') {
        me = [...people].find(([, p]) => p.resume === msg.resume)?.[0] ?? '';
        if (!me) {
          me = `p${++n}`;
          people.set(me, { name: msg.name, resume: randomUUID(), ws });
        }
        people.get(me)!.ws = ws;
        send(me, { type: 'welcome', id: me, resume: people.get(me)!.resume });
        send(me, seatsMessage(call, rules));
        apply(callAway(call, me, false));
        return;
      }
      const read = readCallMessage(msg);
      if (read) receive(me, read);
      else lines.push(`REFUSED ${JSON.stringify(msg).slice(0, 200)}`);
    });
    ws.on('close', () => {
      const p = people.get(me);
      if (p?.ws !== ws) return;
      p.ws = null;
      apply(callAway(call, me, true));
    });
  });
  return {
    lines,
    port: (wss.address() as AddressInfo).port,
    seats: () => call.seats,
    /** Their time to come back ran out. */
    forget: (id: string) => { const { name } = people.get(id)!; people.delete(id); apply(callLeft(call, id), `${name} left`); },
    /** As after a restart of the server: nothing is known any more. */
    restart: () => { call = NO_CALL; for (const { ws } of [...people.values()]) ws?.close(); people.clear(); },
    rules: (next: CallRules) => { Object.assign(rules, next); apply(callRules(call, rules)); },
    stop: () => { for (const ws of wss.clients) ws.terminate(); wss.close(); },
  };
}
