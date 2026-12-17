'use strict';
// Client: sends inputs, interpolates server snapshots (100 ms buffer), draws wiggly verlet noodles.
(() => {
const $ = id => document.getElementById(id), sock = io(), cv = $('c'), ctx = cv.getContext('2d');
const CH = [  // c=body, o=outline, w=thickness
  { n: 'Spaghetti', c: '#f5d547', h: '#fff3a8', w: 14 },
  { n: 'Ramen',     c: '#ff8a4c', h: '#ffc49a', w: 13, curl: 1 },
  { n: 'Udon',      c: '#f4f1ea', h: '#ffffff', w: 20 },
  { n: 'Macaroni',  c: '#ff9ec4', h: '#ffd3e4', w: 17, dash: 1 }
];
const DIR = { jab: [1, 0, .8], ftilt: [1, 0, 1.2], uair: [0, -1, 1.1], dair: [0, 1, 1.1], smash: [1, 0, 1.8], usmash: [0, -1, 1.8] };
const N = 12, SEG = 5.5;
let game = null, buf = [], noodles = [], parts = [], shake = 0, over = null, cam = { x: 0, y: -80, s: .6 }, keys = {};

// ---------- UI ----------
const show = v => { for (const id of ['menu', 'lobby']) $(id).style.display = id === v ? 'flex' : 'none'; cv.style.display = v === 'game' ? 'block' : 'none'; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nm = () => $('name').value.trim() || 'Noodle' + (Math.random() * 99 | 0);
const fail = r => { $('msg').textContent = r.err || ''; };
$('create').onclick = () => sock.emit('create', nm(), fail);
$('join').onclick = () => sock.emit('join', $('code').value, nm(), fail);
$('start').onclick = () => sock.emit('start');
sock.on('lobby', d => {
  game = null; over = null; buf = []; show('lobby'); $('rc').textContent = d.code;
  $('plist').innerHTML = d.players.map((p, i) => `<li style="color:${CH[i].c}">${CH[i].n}: ${esc(p.name)}${p.id === d.host ? ' (host)' : ''}</li>`).join('');
  const host = d.host === sock.id; $('start').style.display = host && d.players.length > 1 ? '' : 'none';
  $('wait').textContent = host ? (d.players.length > 1 ? 'Ready when you are.' : 'Waiting for at least one more player...') : 'Waiting for the host to start...';
});
sock.on('start', d => { game = d; buf = []; noodles = []; parts = []; over = null; show('game'); });
sock.on('snap', s => { s.rt = performance.now(); buf.push(s); if (s.over) over = s.over; });

// ---------- Input ----------
const MAP = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd',
  Space: 'j', KeyZ: 'j', KeyJ: 'a', KeyK: 's', KeyL: 'sh' };
const send = () => game && sock.emit('input', keys);
addEventListener('keydown', e => { const k = MAP[e.code]; if (!k || e.target.tagName === 'INPUT') return; e.preventDefault(); if (!keys[k]) { keys[k] = true; send(); } });
addEventListener('keyup', e => { const k = MAP[e.code]; if (k && keys[k]) { keys[k] = false; send(); } });
addEventListener('blur', () => { keys = {}; send(); });
setInterval(send, 250);  // heartbeat

// ---------- Particles ----------
const rnd = (a, b) => a + Math.random() * (b - a);
function broth(x, y, n, dx) { for (let i = 0; i < n; i++) parts.push({ x, y, vx: rnd(-4, 4) + dx, vy: rnd(-7, 1), l: rnd(25, 50), m: 50, r: rnd(2, 5), g: .35, c: Math.random() < .5 ? '#c8641a' : '#e89a3c' }); }
function flour(x, y, n) { for (let i = 0; i < n; i++) parts.push({ x, y, vx: rnd(-2, 2), vy: rnd(-2.5, 0), l: rnd(20, 40), m: 40, r: rnd(3, 7), g: -.02, c: '#fffdf5' }); }
function fire(ev) {
  if (ev[0] === 'jmp') flour(ev[1], ev[2], 6);
  else if (ev[0] === 'land') flour(ev[1], ev[2], 5);
  else if (ev[0] === 'blk') flour(ev[1], ev[2], 8);
  else if (ev[0] === 'hit') { broth(ev[1], ev[2], 8 + ev[3], ev[4] * ev[3] * .25); flour(ev[1], ev[2], 6); shake = Math.max(shake, Math.min(16, ev[3] * .6)); }
  else if (ev[0] === 'ko') { broth(ev[1], ev[2], 50, 0); flour(ev[1], ev[2], 20); shake = 24; }
}

// ---------- Snapshot interpolation ----------
const lerp = (a, b, k) => a + (b - a) * k;
function sample() {
  const now = performance.now(), rt = now - 100;
  for (const s of buf) if (!s.fired && s.rt <= rt) { s.fired = 1; s.ev.forEach(fire); }
  while (buf.length > 3 && buf[1].rt < rt - 500) buf.shift();
  if (!buf.length) return null;
  let a = buf[0], b = buf[1];
  for (let i = buf.length - 1; i >= 0; i--) if (buf[i].rt <= rt) { a = buf[i]; b = buf[i + 1]; break; }
  if (!b) return a;
  const k = Math.max(0, Math.min(1, (rt - a.rt) / (b.rt - a.rt)));
  return { cd: a.cd, over: a.over, p: a.p.map((p, j) => {
    const q = b.p[j], far = Math.hypot(q.x - p.x, q.y - p.y) > 200;   // teleports (respawn) are not smoothed
    return { ...p, x: far ? q.x : lerp(p.x, q.x, k), y: far ? q.y : lerp(p.y, q.y, k) };
  }) };
}

// ---------- Noodle physics (verlet chain pinned at the feet, springing toward a pose) ----------
function updNoodle(p, T) {
  let n = noodles[p.s];
  if (!n || Math.hypot(p.x - n.q[0].x, p.y - n.q[0].y) > 150) {
    n = noodles[p.s] = { q: [], px: 0, py: 0 };
    for (let i = 0; i <= N; i++) n.q.push({ x: p.x, y: p.y - i * SEG, ox: p.x, oy: p.y - i * SEG });
  }
  const q = n.q; let reach = 0, dx = 0, dy = 0, k = .22, sq = 1, limp = 0;
  if (p.st === 'atk' && game.frames[p.a]) {                    // wind up, whip out, recover
    const F = game.frames[p.a], D = DIR[p.a], t = p.t;
    reach = (t < F[0] ? -.4 * t / F[0] : t < F[0] + F[1] ? 1 : Math.max(0, 1 - (t - F[0] - F[1]) / F[2])) * D[2];
    dx = D[0] * p.f; dy = D[1]; k = .4;
    if (t >= F[0] && t < F[0] + F[1]) { const h = q[N]; flour(h.x, h.y, 1); if (t % 2) broth(h.x, h.y, 1, p.f * 2); }
  } else if (p.st === 'charge') { reach = -.5 - p.ch / 120; dx = p.f; k = .3; }
  else if (p.st === 'shield') { sq = .55; k = .35; }
  else if (p.st === 'dodge') { sq = .45; k = .5; }
  else if (p.st === 'hit' || p.st === 'break') { k = .03; limp = 1; }
  q[0].x = p.x; q[0].y = p.y - 2;
  for (let i = 1; i <= N; i++) {
    const u = i / N, c = q[i];
    let tx = p.x + Math.sin(T * 3 + i * .6) * u * 4 + dx * reach * u * u * 95 - p.f * (p.st === 'charge' ? u * 10 : 0);
    let ty = p.y - i * SEG * sq + dy * reach * u * u * 95 + (dy === 0 ? reach * u * u * 35 : 0);
    if (p.st === 'charge') tx += Math.sin(T * 60) * p.ch / 40;
    const vx = (c.x - c.ox) * .9, vy = (c.y - c.oy) * .9; c.ox = c.x; c.oy = c.y;
    c.x += vx + (tx - c.x) * k; c.y += vy + (ty - c.y) * k + limp * .5;
  }
  const len = SEG * 1.1 * (1 + Math.max(0, reach) * 1.2);
  for (let it = 0; it < 4; it++) for (let i = 1; i <= N; i++) {
    const a = q[i - 1], b = q[i], d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > len) { b.x = a.x + (b.x - a.x) * len / d; b.y = a.y + (b.y - a.y) * len / d; }
  }
  return n;
}
function chain(pts, w, col, ox, dash) {
  ctx.strokeStyle = col; ctx.setLineDash(dash || []);
  for (let i = 0; i < N; i++) { ctx.beginPath(); ctx.moveTo(pts[i].x + ox, pts[i].y); ctx.lineTo(pts[i + 1].x + ox, pts[i + 1].y); ctx.lineWidth = w * (1 - .25 * i / N); ctx.stroke(); }
  ctx.setLineDash([]);
}
function drawNoodle(p, n, T) {
  const c = CH[p.s], q = n.q;
  const pts = q.map((a, i) => ({ x: a.x + (c.curl && i ? Math.sin(T * 8 + i * 1.2) * 2.5 : 0), y: a.y }));
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (p.inv && (T * 60 | 0) % 6 < 3) ctx.globalAlpha = .45;
  if (p.st === 'dodge') ctx.globalAlpha = .4;
  chain(pts, c.w + 5, '#2b1a0e', 0); chain(pts, c.w, c.c, 0);
  chain(pts, c.w * .3, c.h, -c.w * .2, c.dash ? [3, 7] : null);
  const h = pts[N], g = pts[N - 1], f = p.f;
  // toppings
  const dot = (x, y, r, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  if (p.s === 0) { dot(h.x, h.y - 5, 9, '#d63a1e'); dot(h.x - 3, h.y - 8, 3, '#ff8a70'); }                       // tomato sauce
  if (p.s === 1) { dot(h.x + f * 12, h.y + 6, 10, '#fff'); dot(h.x + f * 12, h.y + 6, 5, '#ff7a9a'); dot(h.x - 6, h.y - 8, 3, '#4caf50'); dot(h.x, h.y - 10, 3, '#4caf50'); } // naruto + scallion
  if (p.s === 2) for (let i = 3; i < N; i += 3) dot(pts[i].x + f * 4, pts[i].y, 3.5, '#5bbf4a');                  // scallion rings
  if (p.s === 3) { dot(h.x, h.y - 3, c.w * .35, '#b8567f'); for (let i = 2; i < N; i += 3) dot(pts[i].x, pts[i].y, 2, '#ffb347'); } // tube hole + cheese
  // googly eyes: pupils slosh with head velocity
  const hv = { x: g.x - g.ox, y: g.y - g.oy };
  n.px = lerp(n.px, Math.max(-3.2, Math.min(3.2, -hv.x * .8 + f * 1.5)), .3);
  n.py = lerp(n.py, Math.max(-3, Math.min(3, 1.5 - hv.y * .8)), .3);
  for (const s of [-1, 1]) {
    const ex = g.x + f * 2 + s * 5.5, ey = g.y + 1;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(ex, ey, 6.5, 0, 7); ctx.fill(); ctx.stroke();
    dot(ex + n.px, ey + n.py, 3, '#111');
  }
  ctx.strokeStyle = '#3a1a10'; ctx.lineWidth = 2; ctx.beginPath();                                                // mouth
  if (p.st === 'hit' || p.st === 'break') ctx.arc(g.x + f * 2, g.y + 12, 3, 0, 7);
  else if (p.st === 'atk') ctx.arc(g.x + f * 2, g.y + 11, 4, 0, Math.PI);
  else ctx.arc(g.x + f * 2, g.y + 9, 3, .1, Math.PI - .1);
  ctx.stroke(); ctx.restore();
  if (p.st === 'shield') {                                                                                          // shield shrinks as it takes damage
    ctx.fillStyle = c.c + '55'; ctx.strokeStyle = c.c; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.x, p.y - 32, 14 + p.sh * .32, 0, 7); ctx.fill(); ctx.stroke();
  }
}

// ---------- Scene ----------
function drawStage(T, steam) {
  for (const pl of [{ x1: -240, x2: -90, y: -130 }, { x1: 90, x2: 240, y: -130 }]) {   // chopstick platforms
    ctx.fillStyle = '#7a4a22'; ctx.beginPath(); ctx.roundRect(pl.x1, pl.y, pl.x2 - pl.x1, 12, 6); ctx.fill();
    ctx.fillStyle = '#c0392b'; ctx.fillRect(pl.x1 + 6, pl.y, 8, 12); ctx.fillStyle = '#e0b070'; ctx.fillRect(pl.x1 + 16, pl.y + 2, pl.x2 - pl.x1 - 24, 3);
  }
  const g = ctx.createLinearGradient(0, 0, 0, 70); g.addColorStop(0, '#e6b878'); g.addColorStop(1, '#a8702f');   // cutting board
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-300, 0, 600, 70, 16); ctx.fill();
  ctx.fillStyle = '#f2d4a0'; ctx.fillRect(-296, 0, 592, 6);
  ctx.strokeStyle = 'rgba(90,50,10,.25)'; ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(-280, 18 + i * 11); ctx.bezierCurveTo(-100, 12 + i * 11, 100, 26 + i * 11, 280, 18 + i * 11); ctx.stroke(); }
  ctx.fillStyle = '#4a2a10'; ctx.beginPath(); ctx.arc(255, 38, 11, 0, 7); ctx.fill();                                // handle hole
}
function hud(s, W, H) {
  game.players.forEach((gp, i) => {
    const p = s.p[i], x = W * (i + 1) / (game.players.length + 1), y = H - 70, c = CH[i];
    ctx.fillStyle = 'rgba(30,14,4,.75)'; ctx.beginPath(); ctx.roundRect(x - 80, y - 8, 160, 64, 14); ctx.fill();
    ctx.strokeStyle = c.c; ctx.lineWidth = 3; ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = c.c; ctx.font = '700 14px Trebuchet MS'; ctx.fillText(gp.name, x, y + 10);
    const t = Math.min(1, p.pct / 200); ctx.fillStyle = `rgb(255,${255 - t * 200 | 0},${255 - t * 230 | 0})`;
    ctx.font = '900 30px Trebuchet MS'; ctx.fillText(p.pct + '%', x, y + 38);
    for (let k = 0; k < 3; k++) { ctx.fillStyle = k < p.k ? c.c : 'rgba(255,255,255,.15)'; ctx.beginPath(); ctx.arc(x + 58 - k * 12, y + 46, 4.5, 0, 7); ctx.fill(); }  // stock icons
  });
  ctx.textAlign = 'center'; ctx.fillStyle = '#fff1d0'; ctx.strokeStyle = '#8f2312'; ctx.lineWidth = 8; ctx.lineJoin = 'round';
  const big = t => { ctx.font = '900 90px Trebuchet MS'; ctx.strokeText(t, W / 2, H * .35); ctx.fillText(t, W / 2, H * .35); };
  if (s.cd > 0) big(Math.ceil(s.cd / 60));
  else if (over) { const w = game.players[over.winner]; big(w ? w.name + ' wins!' : 'Draw!'); }
}

let T = 0;
function frame() {
  requestAnimationFrame(frame);
  if (!game) return;
  const dpr = devicePixelRatio || 1, W = innerWidth, H = innerHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); T += 1 / 60;
  const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#f6c77a'); bg.addColorStop(1, '#8a3b12');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 14; i++) { const x = (i * 173 + T * 12) % (W + 100) - 50, y = H - ((T * 30 + i * 97) % H); ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.beginPath(); ctx.arc(x, y, 30 + i * 3, 0, 7); ctx.fill(); } // steam
  const s = sample(); if (!s) return;
  // camera: frame all living players + the stage
  let x0 = -350, x1 = 350, y0 = -220, y1 = 100;
  for (const p of s.p) if (!p.d) { x0 = Math.min(x0, p.x - 120); x1 = Math.max(x1, p.x + 120); y0 = Math.min(y0, p.y - 160); y1 = Math.max(y1, p.y + 60); }
  const ts = Math.min(W / (x1 - x0 + 160), H / (y1 - y0 + 220));
  cam.x = lerp(cam.x, (x0 + x1) / 2, .08); cam.y = lerp(cam.y, (y0 + y1) / 2 + 30, .08); cam.s = lerp(cam.s, ts, .08);
  shake *= .88;
  ctx.save(); ctx.translate(W / 2 + rnd(-shake, shake), H / 2 + rnd(-shake, shake)); ctx.scale(cam.s, cam.s); ctx.translate(-cam.x, -cam.y);
  drawStage(T);
  for (const p of s.p) {
    if (p.d) continue;
    if (p.st === 'resp') { ctx.fillStyle = '#f2d4a0'; ctx.beginPath(); ctx.roundRect(-50, -298, 100, 10, 5); ctx.fill(); }
    drawNoodle(p, updNoodle(p, T), T);
  }
  for (const q of parts) { q.x += q.vx; q.y += q.vy; q.vy += q.g; q.l--; ctx.globalAlpha = Math.max(0, q.l / q.m); ctx.fillStyle = q.c; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1; parts = parts.filter(q => q.l > 0);
  ctx.restore();
  hud(s, W, H);
}
frame();
})();
