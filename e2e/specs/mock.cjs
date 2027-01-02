// Four designs for the emoji bar, drawn as plain HTML. Nothing of the app is in here.
const E = (e, s, x, y, o = {}) =>
  `<span class="e" style="font-size:${s}px;left:${x}px;top:${y}px;opacity:${o.o ?? 1};transform:translate(-50%,-50%) rotate(${o.r ?? 0}deg);${o.css ?? ''}">${e}</span>`;
const scene = (w, h, id) => `<svg class="film" viewBox="0 0 915 412" preserveAspectRatio="xMidYMid slice" width="${w}" height="${h}">
<defs><linearGradient id="s${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#141433"/><stop offset=".45" stop-color="#4b2f63"/><stop offset=".72" stop-color="#c2627a"/><stop offset="1" stop-color="#f2a477"/></linearGradient>
<linearGradient id="w${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f4f6d"/><stop offset="1" stop-color="#1c1a38"/></linearGradient>
<radialGradient id="m${id}"><stop offset="0" stop-color="#fff3d6"/><stop offset=".35" stop-color="#ffe2b0" stop-opacity=".75"/><stop offset="1" stop-color="#ffcf9a" stop-opacity="0"/></radialGradient></defs>
<rect width="915" height="412" fill="url(#s${id})"/>
${Array.from({ length: 46 }, (_, i) => `<circle cx="${(i * 197) % 915}" cy="${(i * 53) % 150}" r="${0.6 + (i % 3) * 0.45}" fill="#fff" opacity="${0.35 + (i % 4) * 0.15}"/>`).join('')}
<circle cx="390" cy="222" r="92" fill="url(#m${id})"/><circle cx="390" cy="222" r="25" fill="#fff1d2"/>
<path d="M0 262 L90 196 L160 236 L262 150 L352 238 L432 204 L520 246 L640 158 L742 232 L820 188 L915 240 V290 H0Z" fill="#54365f"/>
<path d="M0 286 L120 236 L230 276 L330 246 L470 284 L600 240 L720 280 L840 244 L915 270 V300 H0Z" fill="#33254a"/>
<rect y="290" width="915" height="122" fill="url(#w${id})"/>
${Array.from({ length: 9 }, (_, i) => `<rect x="${372 - i * 4}" y="${298 + i * 11}" width="${36 + i * 8}" height="2.4" rx="1.2" fill="#ffdcae" opacity="${0.75 - i * 0.07}"/>`).join('')}
<path d="M498 334 h86 q-8 20 -24 20 h-40 q-16 0 -22 -20Z" fill="#120f22"/><path d="M540 334 V262 L576 322 H540Z" fill="#1b1630"/><circle cx="524" cy="322" r="6" fill="#120f22"/><path d="M516 336 q8 -14 16 0Z" fill="#120f22"/>
<path d="M0 412 V350 Q60 330 130 362 T300 396 L330 412Z" fill="#0d0b1a"/></svg>`;
const face = (x, y, r, a, b) =>
  `<div class="face" style="left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;background:linear-gradient(160deg,${a},${b})"><i style="width:${r * 0.72}px;height:${r * 0.72}px;top:${r * 0.5}px"></i><b style="width:${r * 1.5}px;height:${r}px;top:${r * 1.35}px"></b></div>`;
const circles = (w) => face(w - 62, 62, 42, '#8fb7d9', '#3f5f86') + face(w - 158, 58, 38, '#e0b48a', '#8a5a47');
const float = (e, s, x, y, n, r = 0, o = 0.92) => E(e, s, x, y, { r, o }) + `<span class="n" style="left:${x}px;top:${y + s * 0.72}px">${n}</span>`;
const finger = (x, y, s = 50) => `<div class="finger" style="left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px"></div>`;
const side = (id, inner) => `<div class="phone side">${scene(915, 412, id)}${circles(915)}${inner}</div>`;
const msg = (who, text) => `<p><b>${who}</b>${text}</p>`;
const up = (id, inner, over = '') =>
  `<div class="phone up"><div class="top">${scene(412, 232, id)}${over}</div><div class="head"><u></u><div><strong>Lake at dusk</strong><small>Friday · 3 here</small></div></div>
<div class="chat">${msg('Asha', 'this part!!')}${msg('Ravi', 'the music here')}${msg('Asha', 'don’t spoil it')}${msg('You', 'watch the boat')}</div><div class="box">Message</div>${face(370, 42, 31, '#8fb7d9', '#3f5f86')}${face(300, 40, 28, '#e0b48a', '#8a5a47')}${inner}</div>`;
const ring = (w, h, cx, cy, r1, r2, a0, a1) => {
  const p = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [A, B, C, D] = [p(r2, a0), p(r2, a1), p(r1, a1), p(r1, a0)];
  return `<div class="glass" style="width:${w}px;height:${h}px;clip-path:path('M${A} A${r2} ${r2} 0 0 1 ${B} L${C} A${r1} ${r1} 0 0 0 ${D}Z')"></div>
<svg class="line" width="${w}" height="${h}"><path d="M${A} A${r2} ${r2} 0 0 1 ${B} L${C} A${r1} ${r1} 0 0 0 ${D}Z" fill="none" stroke="#fff" stroke-opacity=".2"/></svg>`;
};
const onArc = (list, cx, cy, r, a0, a1, s, big) =>
  list.map((e, i) => {
    const a = a0 + ((a1 - a0) * i) / (list.length - 1);
    const at = i === big ? r + 26 : r;
    return E(e, i === big ? s * 2 : s, cx + at * Math.cos(a), cy + at * Math.sin(a), i === big ? { css: 'filter:drop-shadow(0 6px 10px #0009)' } : {});
  }).join('');
const P = Math.PI;
const rest = (x, y, e = '❤️', s = 46) => `<div class="btn" style="left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px"></div>${E(e, s * 0.5, x, y, { o: 0.95 })}`;

const fan = (w, h, cx, cy, [r1, r2], [ra, rb], inner, outer, big) => {
  const at = (r, i, n) => { const a = P * (1.07 + (0.36 * i) / (n - 1)); return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const put = (list, r, s) => list.map((e, i) => (list === outer && i === big ? '' : E(e, s, ...at(r, i, list.length)))).join('');
  return ring(w, h, cx, cy, r1, r2, P, P * 1.5) + put(inner, ra, 25) + put(outer, rb, 27) + finger(...at(rb, big, outer.length), 46) +
    E(outer[big], 58, ...at(rb + 66, big, outer.length), { css: 'filter:drop-shadow(0 6px 10px #0009)' });
};
const IN = ['😂', '😍', '😱', '🔥', '❤️'];
const OUT = ['👏', '🍿', '💀', '🎉', '👀', '🥳', '😭', '💋'];
const designs = [
  {
    key: '1-thumb-fan', name: '1  Thumb fan',
    say: 'One small button rests in the corner. Press it and your emojis open around your thumb. Slide to one and let go, or turn the fan to see more.',
    a: ['At rest', side('a1', rest(871, 366))],
    b: ['Open', side('a2', fan(915, 412, 915, 412, [98, 236], [132, 198], IN, OUT, 3) + rest(871, 366) + float('🎉', 52, 560, 150, 'You', -8) + float('😂', 30, 300, 190, 'Ravi', 6))],
    c: up('a3', fan(412, 915, 412, 900, [78, 208], [108, 172], IN.slice(0, 4), OUT.slice(0, 7), 3) + rest(378, 866, '❤️', 42), float('🎉', 40, 150, 120, 'You', -6) + float('😂', 26, 232, 168, 'Ravi', 5)),
  },
  {
    key: '2-shelf', name: '2  Shelf',
    say: 'Emojis stand on the film’s own line, with no box behind them. The one under your finger jumps up, like a wave, and flies when you let go.',
    a: ['At rest', side('b1', shelf(915, 388, 34, 0.55, 20))],
    b: ['In use', side('b2', shelf(915, 372, 40, 1, 26, 6) + float('🍿', 50, 498, 196, 'You', 7) + float('😍', 30, 268, 222, 'Asha', -6))],
    c: up('b3', `<div class="seam" style="top:232px"></div>` + shelf(412, 232, 42, 1, 27, 3, 8) + finger(185, 218, 44), float('🔥', 36, 120, 96, 'You', 4)),
  },
  {
    key: '3-two-thumbs', name: '3  Two thumbs',
    say: 'Half your emojis curve around each thumb, so you never let go of the phone. They fade almost away when you aren’t using them.',
    a: ['At rest', side('c1', thumbs(915, 412, 0.3))],
    b: ['In use', side('c2', thumbs(915, 412, 1, 2) + float('😱', 50, 306, 168, 'You', -7) + float('👏', 32, 596, 214, 'Ravi', 6))],
    c: up('c3', thumbsUp(), float('🔥', 40, 206, 128, 'You', 5)),
  },
  {
    key: '4-slingshot', name: '4  Slingshot',
    say: 'Only one emoji waits at the edge. Swipe it up or down to change it. Pull it back and let go: it flies where you aimed, and bigger the further you pull.',
    a: ['At rest', side('d1', `<div class="pill" style="left:853px;top:166px;width:46px;height:118px"></div>${E('😍', 17, 876, 184, { o: 0.45 })}${E('😂', 29, 876, 225)}${E('🔥', 17, 876, 266, { o: 0.45 })}`)],
    b: ['Pulled', side('d2', sling([742, 214], [742, 282], [866, 318], [330, 118], 915, 412) + E('😂', 58, 866, 318, { r: 14 }) + finger(884, 338) + float('😂', 74, 330, 122, 'You', -14, 0.55))],
    c: up('d3', sling([176, 262], [236, 262], [254, 420], [140, 96], 412, 915) + E('🔥', 50, 254, 420, { r: 10 }) + finger(266, 438), float('🔥', 62, 140, 98, 'You', -10, 0.6)),
  },
];
function shelf(w, y, step, o, s, big = -1, n = 15) {
  const list = ['😂', '😍', '😱', '🔥', '❤️', '👏', '🍿', '💀', '👀', '🎉', '🥳', '😭', '💋', '🤯', '🫶'].slice(0, n);
  const x0 = w / 2 - ((list.length - 1) * step) / 2;
  const marks = [0.12, 0.2, 0.31, 0.33, 0.47, 0.55].map((p, i) => `<i style="left:${24 + p * (w - 48)}px;height:${4 + (i % 3) * 3}px;top:${y - 5 - (i % 3) * 3}px"></i>`).join('');
  return `<div class="track" style="left:24px;top:${y}px;width:${w - 48}px"><em style="width:58%"></em></div><div class="marks" style="opacity:${o}">${marks}</div>` +
    list.map((e, i) => {
      const d = big < 0 ? 9 : Math.abs(i - big);
      const k = d === 0 ? 1.9 : d === 1 ? 1.35 : d === 2 ? 1.12 : 1;
      return E(e, s * k, x0 + i * step, y - 4 - (s * k) / 2 - (d === 0 ? 42 : d === 1 ? 10 : 0), { o, css: 'filter:drop-shadow(0 2px 4px #0008)' });
    }).join('') + (big >= 0 && w > 500 ? finger(x0 + big * step, y - 16, 46) : '');
}
function curve(list, flip, mark, w, x0, y0, r, o = 1) {
  return list.map((e, i) => {
    const a = -P * 0.43 + (P * 0.43 * i) / (list.length - 1);
    const pos = (q) => { const x = x0 + q * Math.cos(a); return [flip ? w - x : x, y0 + q * Math.sin(a)]; };
    return mark === i ? finger(...pos(r), 46) + E(e, 54, ...pos(r + 58), { css: 'filter:drop-shadow(0 4px 8px #0008)' }) : E(e, 28, ...pos(r), { o, css: 'filter:drop-shadow(0 2px 5px #000a)' });
  }).join('');
}
function thumbs(w, h, o, big = -1) {
  return curve(['😂', '😍', '😱', '🥳', '❤️'], false, big, w, 6, h - 30, 140, o) + curve(['👏', '🔥', '🍿', '💀', '👀'], true, -1, w, 6, h - 30, 140, o);
}
function thumbsUp() {
  return curve(['😂', '😍', '😱', '❤️'], false, -1, 412, 8, 822, 128) + curve(['👏', '🔥', '🍿', '💀'], true, 1, 412, 8, 822, 128);
}
function sling(A, B, F, T, w, h) {
  const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  const C = [(M[0] + T[0]) / 2, Math.min(M[1], T[1]) - 46];
  return `<svg class="line" width="${w}" height="${h}"><path d="M${A} L${F} L${B}" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M${M} Q${C} ${T}" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="3.5" stroke-dasharray="0.1 13" stroke-linecap="round"/>
<circle cx="${A[0]}" cy="${A[1]}" r="5" fill="#fff"/><circle cx="${B[0]}" cy="${B[1]}" r="5" fill="#fff"/></svg>`;
}
const css = `*{box-sizing:border-box;margin:0}body{width:1500px;height:1085px;background:#e9e6e0;font-family:Inter,Roboto,"Liberation Sans",Arial,sans-serif;color:#1b1a1f;position:relative}
h1{position:absolute;left:50px;top:26px;font-size:42px;letter-spacing:-.5px;white-space:pre}.say{position:absolute;left:50px;top:82px;width:930px;font-size:21px;line-height:1.35;color:#4c4953}
.cap{position:absolute;font-size:17px;font-weight:700;color:#6b6772}
.phone{position:absolute;overflow:hidden;border-radius:30px;background:#111;box-shadow:0 0 0 7px #17161b,0 18px 40px #0004}.side{width:915px;height:412px}.up{width:412px;height:915px;background:#faf8f4}
.film{display:block}.top{position:relative;height:232px;overflow:visible}.phone .top .film{border-radius:0}
.e{position:absolute;line-height:1;font-family:"Noto Color Emoji";white-space:nowrap}.n{position:absolute;transform:translateX(-50%);color:#fff;font-size:12px;font-weight:600;text-shadow:0 1px 4px #000}
.face{position:absolute;border-radius:50%;overflow:hidden;box-shadow:0 4px 14px #0006}.face i,.face b{position:absolute;left:50%;transform:translateX(-50%);border-radius:50%;background:#fff5;}
.finger{position:absolute;border-radius:50%;background:#ffffff38;border:2px solid #ffffffc0;box-shadow:0 2px 10px #0006}
.up .chat~.finger{background:#00000018;border-color:#0007;box-shadow:none}
.btn{position:absolute;border-radius:50%;background:#0006;border:1px solid #ffffff38}.pill{position:absolute;border-radius:24px;background:#0005;border:1px solid #ffffff2b}
.glass{position:absolute;left:0;top:0;background:#100e1c99}.up .glass{background:#1b1a1fd9}.line{position:absolute;left:0;top:0}
.up>svg.line path{stroke:#2a2830}.up>svg.line circle{fill:#2a2830}
.head{display:flex;gap:12px;align-items:center;padding:12px 16px;border-bottom:1px solid #0001}.head u{width:40px;height:40px;border-radius:11px;background:#cfe0ea}.head strong{display:block;font-size:17px}.head small{color:#77727d;font-size:13px}
.chat{padding:18px 18px}.chat p{font-size:15.5px;margin-bottom:13px}.chat b{display:block;font-size:12.5px;color:#77727d;margin-bottom:2px}
.box{position:absolute;left:14px;right:66px;bottom:26px;height:46px;border-radius:23px;background:#eeebe4;color:#8a8690;font-size:15.5px;line-height:46px;padding-left:18px}
.track{position:absolute;height:3px;border-radius:2px;background:#fff6}.track em{display:block;height:3px;border-radius:2px;background:#fff}.marks i{position:absolute;width:4px;border-radius:2px;background:#fff}
.seam{position:absolute;left:0;right:0;height:0}`;
module.exports = designs.map((d) => ({
  key: d.key,
  html: `<!doctype html><meta charset="utf-8"><style>${css}</style><body><h1>${d.name}</h1><div class="say">${d.say}</div>
<div class="cap" style="left:57px;top:152px">Sideways: ${d.a[0].toLowerCase()}</div><div style="position:absolute;left:57px;top:180px">${d.a[1]}</div>
<div class="cap" style="left:57px;top:614px">Sideways: ${d.b[0].toLowerCase()}</div><div style="position:absolute;left:57px;top:642px">${d.b[1]}</div>
<div class="cap" style="left:1030px;top:108px">Upright</div><div style="position:absolute;left:1030px;top:139px">${d.c}</div></body>`,
}));
