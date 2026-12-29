// The road between two pages, so a test can cut it. Every address a page offers is
// swapped for one of ours, which passes the packets on, or doesn't.
import { createSocket, type Socket } from 'node:dgram';
import type { Signal } from '@sang/protocol/room';

export function startWire() {
  const standIns = new Map<string, Promise<Socket>>();
  const wire = {
    /** Share of the packets that get lost, 0 to 1. */
    loss: 0,
    async pass(data: Signal): Promise<Signal> {
      if (data.k === 'sdp')
        return { ...data, sdp: { ...data.sdp, sdp: data.sdp.sdp.replace(/^a=candidate.*\r\n/gm, '') } };
      if (data.k !== 'ice') return data;
      const list = [];
      for (const c of data.list) {
        const [all, ip, port] = /^\S+ \d udp \d+ (\S+) (\d+) typ host/i.exec(c.candidate ?? '') ?? [];
        if (!all || !ip || ip.includes(':')) continue;
        const { port: ours } = (await standIn(`${ip}:${port}`)).address();
        list.push({ ...c, candidate: c.candidate?.replace(` ${ip} ${port} `, ` ${ip} ${ours} `) });
      }
      return { ...data, list };
    },
    stop: async () => {
      for (const s of standIns.values()) (await s).close();
    },
  };
  // One of ours for each address of theirs. What reaches it goes on to that address,
  // from the one that stands for the sender.
  function standIn(address: string): Promise<Socket> {
    let ready = standIns.get(address);
    if (!ready) {
      ready = new Promise((done) => {
        const socket = createSocket('udp4');
        const [ip, port] = address.split(':') as [string, string];
        socket.on('message', (packet, from) => {
          if (Math.random() < wire.loss) return;
          void standIn(`${from.address}:${from.port}`).then((s) => {
            s.send(packet, Number(port), ip, () => {});
          });
        });
        socket.on('error', () => {});
        socket.bind(0, () => done(socket));
      });
      standIns.set(address, ready);
    }
    return ready;
  }
  return wire;
}
