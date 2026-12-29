// One device in the test room.
import { createPlayer, type Opened } from '../src/index';

const who = new URLSearchParams(location.search).get('who')!;
const said: string[] = [];
const places: unknown[] = [];
let ws: WebSocket | null = null;
let stay = true;

const player = createPlayer({
  send(msg) {
    if (ws?.readyState !== 1) return false;
    ws.send(JSON.stringify(msg));
    return true;
  },
  me: () => who,
  source: {
    open: async (film): Promise<Opened> => {
      const file = film.key.slice(4);
      return { key: film.key, title: film.title, kind: file.endsWith('.m3u8') ? 'hls' : 'file', url: `/film/${file}?who=${who}` };
    },
    renew: async (film) => ({ url: film.url }),
  },
  said: (text) => said.push(text),
  place: (place, leaving) => places.push({ ...place, leaving }),
  keep: { get: (n) => localStorage.getItem(n), set: (n, v) => { if (v === null) localStorage.removeItem(n); else localStorage.setItem(n, v); } },
});
document.body.append(player.box);

function connect() {
  if (!stay) return;
  ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws?who=${who}`);
  ws.onopen = () => player.connected();
  ws.onmessage = (e) => player.receive(JSON.parse(e.data));
  ws.onclose = () => { player.disconnected(); setTimeout(connect, 500); };
}
connect();
const w = window as unknown as Record<string, unknown>;
Object.assign(w, {
  player, said, places,
  net(on: boolean) { stay = on; if (on) connect(); else ws?.close(); },
});
