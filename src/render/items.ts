import { ITEM_INFO, MINE_RADIUS, SMOKE_RADIUS, type ItemKind, type ItemState, type ItemView } from '../sim/items';

/** Party mode drawing: item boxes, things in flight and on the track, item effects and the item slot. */

/** A rainbow car's paint right now (cycles through the colours). */
export function rainbowColor(time: number, id: string): string {
  const offset = [...id].reduce((h, c) => h + c.charCodeAt(0), 0) * 37;
  return `hsl(${Math.round((time * 540 + offset) % 360)}, 95%, 55%)`;
}

/** Boxes (world metres): small spinning cubes in shifting colours with a "?". */
export function drawItemBoxes(ctx: CanvasRenderingContext2D, view: ItemView, time: number): void {
  const size = 2.2;
  view.boxes.forEach((b, i) => {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(time * 1.5 + i);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = `hsl(${Math.round((time * 120 + i * 50) % 360)}, 90%, 60%)`;
    ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.25;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(-size / 2, -size / 2, size, size);
    ctx.rotate(-(time * 1.5 + i));
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 1.7px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 0.1);
    ctx.restore();
  });
}

/**
 * Looks only, worked out on each machine from what it is shown: smoke trails behind rockets,
 * explosions where a rocket or a dropped item went off, scorch marks they leave on the road,
 * and the tyres a hit barrier throws about.
 */
interface Puff {
  x: number;
  y: number;
  t: number;
  blue: boolean;
}
interface Blast {
  x: number;
  y: number;
  t: number;
  size: number;
  oil: boolean;
  seed: number;
}
interface Scorch {
  x: number;
  y: number;
  t: number;
  r: number;
  seed: number;
}
interface Flung {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  a: number;
  t: number;
}
const fx = {
  last: -Infinity,
  lastPuff: -Infinity,
  puffs: [] as Puff[],
  rockets: [] as { kind: string; x: number; y: number; heading: number }[],
  drops: new Map<string, { kind: string; x: number; y: number; heading: number }>(),
  blasts: [] as Blast[],
  scorches: [] as Scorch[],
  flung: [] as Flung[],
};
const PUFF_LIFE = 1.3;
const BLAST_LIFE = 1.1;
const SCORCH_LIFE = 30;
const FLUNG_LIFE = 8;

/** A small repeatable random number from a seed. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function blast(x: number, y: number, t: number, size: number, oil = false): void {
  const seed = Math.abs(Math.round(x * 7 + y * 13));
  fx.blasts.push({ x, y, t, size, oil, seed });
  if (!oil) fx.scorches.push({ x, y, t, r: 2.2 * size, seed });
  if (fx.scorches.length > 40) fx.scorches.shift();
}

/** Note what appeared and vanished since the last frame (a rocket that vanished went off). */
function trackFx(view: ItemView, time: number): void {
  // A new race (or a replay going back): start clean.
  if (time < fx.last - 0.5) {
    fx.puffs = [];
    fx.blasts = [];
    fx.scorches = [];
    fx.flung = [];
    fx.rockets = [];
    fx.drops.clear();
    fx.lastPuff = -Infinity;
  }
  const dt = Math.max(0, Math.min(0.1, time - fx.last));
  fx.last = time;
  if (time - fx.lastPuff >= 1 / 40) {
    fx.lastPuff = time;
    for (const m of view.rockets) {
      const back = m.kind === 'blue' ? 1.6 : 1.1;
      fx.puffs.push({ x: m.x - Math.cos(m.heading) * back, y: m.y - Math.sin(m.heading) * back, t: time, blue: m.kind === 'blue' });
    }
  }
  fx.puffs = fx.puffs.filter((p) => time - p.t < PUFF_LIFE).slice(-500);
  for (const p of fx.rockets) {
    if (!view.rockets.some((r) => r.kind === p.kind && Math.hypot(r.x - p.x, r.y - p.y) < 25)) blast(p.x, p.y, time, p.kind === 'blue' ? 1.5 : 1);
  }
  fx.rockets = view.rockets.map((r) => ({ ...r }));
  const seen = new Set<string>();
  for (const d of view.drops) {
    const key = `${d.kind}|${d.x.toFixed(1)}|${d.y.toFixed(1)}`;
    seen.add(key);
    if (!fx.drops.has(key)) fx.drops.set(key, { kind: d.kind, x: d.x, y: d.y, heading: d.heading });
  }
  for (const [key, d] of fx.drops) {
    if (seen.has(key)) continue;
    fx.drops.delete(key);
    if (d.kind === 'mine') blast(d.x, d.y, time, 1.4);
    else if (d.kind === 'oil') blast(d.x, d.y, time, 1, true);
    else if (d.kind === 'barrier') {
      // Tyres don't burn: no fireball, the stack just comes apart.
      // The tyres are thrown about and roll to a stop.
      for (let k = 0; k < 8; k++) {
        const a = d.heading + (hash(k + d.x) - 0.5) * 2.4;
        const sp = 8 + 14 * hash(k * 3.1 + d.y);
        const across = (k % 4) - 1.5;
        fx.flung.push({
          x: d.x - Math.sin(d.heading) * across,
          y: d.y + Math.cos(d.heading) * across,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          spin: (hash(k) - 0.5) * 12,
          a: 0,
          t: time,
        });
      }
    }
  }
  fx.blasts = fx.blasts.filter((b) => time - b.t < BLAST_LIFE);
  fx.scorches = fx.scorches.filter((s) => time - s.t < SCORCH_LIFE);
  fx.flung = fx.flung.filter((f) => time - f.t < FLUNG_LIFE).slice(-48);
  for (const f of fx.flung) {
    const slow = Math.max(0, 1 - 2.2 * dt);
    f.vx *= slow;
    f.vy *= slow;
    f.spin *= slow;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.a += f.spin * dt;
  }
}

/** A blob with a wobbly edge (oil, scorch marks), around (0, 0). */
function blobPath(ctx: CanvasRenderingContext2D, rx: number, ry: number, seed: number, wobble: number, points = 18): void {
  ctx.beginPath();
  for (let k = 0; k <= points; k++) {
    const a = (k / points) * Math.PI * 2;
    const r = 1 + wobble * (hash(seed + (k % points) * 1.7) - 0.5) * 2;
    const x = Math.cos(a) * rx * r;
    const y = Math.sin(a) * ry * r;
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** A spilt oil slick: near-black, glossy, with a rainbow film on top. */
function drawOil(ctx: CanvasRenderingContext2D, seed: number, time: number): void {
  ctx.save();
  blobPath(ctx, 2.6, 1.9, seed, 0.22);
  const g = ctx.createRadialGradient(0.3, -0.2, 0.2, 0, 0, 2.8);
  g.addColorStop(0, 'rgba(18, 14, 10, 0.96)');
  g.addColorStop(0.75, 'rgba(10, 8, 6, 0.92)');
  g.addColorStop(1, 'rgba(25, 20, 15, 0.7)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();
  // Thin-film colours drifting slowly over the surface.
  ctx.globalCompositeOperation = 'lighter';
  const drift = time * 0.25;
  const film = ctx.createLinearGradient(-2.5 + Math.sin(drift) * 0.6, -1.5, 2.5, 1.8 + Math.cos(drift) * 0.6);
  film.addColorStop(0, 'rgba(120, 40, 160, 0)');
  film.addColorStop(0.3, 'rgba(60, 120, 200, 0.11)');
  film.addColorStop(0.45, 'rgba(60, 190, 120, 0.1)');
  film.addColorStop(0.6, 'rgba(220, 180, 50, 0.1)');
  film.addColorStop(0.75, 'rgba(200, 60, 140, 0.1)');
  film.addColorStop(1, 'rgba(120, 40, 160, 0)');
  ctx.fillStyle = film;
  ctx.fillRect(-3, -3, 6, 6);
  // A bright gloss where the sky catches it.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.beginPath();
  ctx.ellipse(-0.6, -0.55, 0.9, 0.28, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Splashes round the edge.
  ctx.fillStyle = 'rgba(12, 10, 8, 0.9)';
  for (let k = 0; k < 6; k++) {
    const a = hash(seed + k * 9.3) * Math.PI * 2;
    const r = 2.7 + hash(seed + k * 4.1) * 0.9;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r, Math.sin(a) * r * 0.75, 0.12 + 0.18 * hash(seed + k), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** One racing tyre seen from above (a ring with tread, the hole showing the ground). */
function drawTyre(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = '#121212';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  // Tread blocks round the outside.
  ctx.strokeStyle = '#2c2c2c';
  ctx.lineWidth = r * 0.08;
  ctx.beginPath();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
    ctx.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
  }
  ctx.stroke();
  // Sidewall with a worn highlight, and the hole in the middle.
  ctx.strokeStyle = '#3a3a3a';
  ctx.lineWidth = r * 0.07;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.62, Math.PI * 1.05, Math.PI * 1.7);
  ctx.stroke();
  ctx.fillStyle = '#262626';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A tyre barrier: four bolted stacks across the road, a conveyor belt over the face that following cars hit. */
function drawBarrier(ctx: CanvasRenderingContext2D): void {
  const r = 0.62;
  const across = [-1.86, -0.62, 0.62, 1.86];
  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fillRect(-r + 0.25, -2.5 + 0.25, 2 * r + 0.2, 5);
  for (const y of across) drawTyre(ctx, 0, y, r);
  // Bolts holding the stacks together.
  ctx.fillStyle = '#9aa0a6';
  for (let k = 0; k < across.length - 1; k++) {
    ctx.beginPath();
    ctx.arc(0, (across[k] + across[k + 1]) / 2, 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  // The belt over the face that cars hit (the back: it was dropped behind a car), in red and white panels.
  for (let k = 0; k < 6; k++) {
    ctx.fillStyle = k % 2 ? '#f2f2f2' : '#d4202a';
    ctx.fillRect(-r - 0.2, -2.5 + (k * 5) / 6, 0.22, 5 / 6 + 0.01);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.05;
  ctx.strokeRect(-r - 0.2, -2.5, 0.22, 5);
}

/** Your own landmine: a flat olive disc with a pressure plate, a blinking arming light, its blast ring. */
function drawMine(ctx: CanvasRenderingContext2D, time: number): void {
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = '#ff4136';
  ctx.lineWidth = 0.15;
  ctx.setLineDash([0.6, 0.6]);
  ctx.beginPath();
  ctx.arc(0, 0, MINE_RADIUS, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.85;
  const g = ctx.createRadialGradient(-0.2, -0.2, 0.1, 0, 0, 0.75);
  g.addColorStop(0, '#6f7548');
  g.addColorStop(1, '#3c4024');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 0.75, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2a2d18';
  ctx.lineWidth = 0.06;
  for (const r of [0.55, 0.36]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#4a4f2c';
  ctx.beginPath();
  ctx.arc(0, 0, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = Math.sin(time * 8) > 0 ? '#ff2a1a' : '#4a0a05';
  ctx.beginPath();
  ctx.arc(0.5, 0, 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/**
 * Items on the track, under the cars (world metres): scorch marks, oil slicks, tyre barriers
 * and mines, and tyres thrown about. Mines are hidden: only the driver who dropped one sees it.
 */
export function drawDrops(ctx: CanvasRenderingContext2D, view: ItemView, meId: string, time: number): void {
  trackFx(view, time);
  for (const s of fx.scorches) {
    const fade = 1 - (time - s.t) / SCORCH_LIFE;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.globalAlpha = 0.6 * Math.min(1, fade * 3);
    blobPath(ctx, s.r, s.r * 0.9, s.seed, 0.25, 14);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s.r * 1.2);
    g.addColorStop(0, 'rgba(10, 8, 6, 1)');
    g.addColorStop(0.6, 'rgba(20, 16, 12, 0.7)');
    g.addColorStop(1, 'rgba(30, 25, 20, 0)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }
  for (const d of view.drops) {
    if (d.kind === 'smoke' || (d.kind === 'mine' && d.owner !== meId)) continue;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.heading);
    if (d.kind === 'oil') drawOil(ctx, Math.abs(Math.round(d.x * 7 + d.y * 13)), time);
    else if (d.kind === 'barrier') drawBarrier(ctx);
    else drawMine(ctx, time);
    ctx.restore();
  }
  for (const f of fx.flung) {
    const left = FLUNG_LIFE - (time - f.t);
    ctx.globalAlpha = Math.min(1, left);
    drawTyre(ctx, f.x, f.y, 0.62, f.a);
    ctx.globalAlpha = 1;
  }
}

/** Smoke clouds, drawn over the cars so they hide whoever is inside: soft billows that churn. */
export function drawSmoke(ctx: CanvasRenderingContext2D, view: ItemView, time: number): void {
  for (const d of view.drops) {
    if (d.kind !== 'smoke') continue;
    const seed = Math.abs(Math.round(d.x * 7 + d.y * 13));
    ctx.save();
    ctx.translate(d.x, d.y);
    // A dense core, so a car inside can't be seen.
    ctx.fillStyle = 'rgba(176, 176, 172, 0.92)';
    blobPath(ctx, SMOKE_RADIUS * 0.62, SMOKE_RADIUS * 0.62, seed, 0.12, 16);
    ctx.fill();
    for (let k = 0; k < 14; k++) {
      const a = k * 2.39996 + seed + time * (0.12 + 0.05 * hash(seed + k));
      const r = SMOKE_RADIUS * (0.25 + 0.5 * hash(seed + k * 3.7));
      const size = SMOKE_RADIUS * (0.32 + 0.18 * hash(seed + k * 1.3)) * (1 + 0.07 * Math.sin(time * 1.3 + k));
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const shade = 150 + Math.round(70 * hash(seed + k * 5.9));
      const g = ctx.createRadialGradient(x - size * 0.25, y - size * 0.25, 0, x, y, size);
      g.addColorStop(0, `rgba(${shade + 15}, ${shade + 15}, ${shade + 12}, 0.85)`);
      g.addColorStop(0.6, `rgba(${shade}, ${shade}, ${shade - 4}, 0.6)`);
      g.addColorStop(1, `rgba(${shade}, ${shade}, ${shade}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/** A missile from above, nose along +x, about 2.2 m long: white body, coloured band, swept fins, a burning motor. */
function drawMissile(ctx: CanvasRenderingContext2D, band: string, time: number, scale: number, wings: boolean): void {
  ctx.save();
  ctx.scale(scale, scale);
  // Motor flame and its glow.
  const flicker = 0.85 + 0.3 * Math.sin(time * 70) * Math.sin(time * 23);
  const glow = ctx.createRadialGradient(-1.2, 0, 0, -1.2, 0, 0.85 * flicker);
  glow.addColorStop(0, 'rgba(255, 240, 200, 0.95)');
  glow.addColorStop(0.35, 'rgba(255, 150, 40, 0.6)');
  glow.addColorStop(1, 'rgba(255, 90, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(-1.2, 0, 0.85 * flicker, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff6d8';
  ctx.beginPath();
  ctx.moveTo(-1.05, -0.12);
  ctx.lineTo(-1.05 - 1.1 * flicker, 0);
  ctx.lineTo(-1.05, 0.12);
  ctx.fill();
  // Tail fins (swept back), and wings for the long-range one.
  ctx.fillStyle = '#5a5e66';
  ctx.beginPath();
  ctx.moveTo(-0.55, 0.15);
  ctx.lineTo(-1.0, 0.55);
  ctx.lineTo(-1.05, 0.55);
  ctx.lineTo(-0.95, 0.15);
  ctx.moveTo(-0.55, -0.15);
  ctx.lineTo(-1.0, -0.55);
  ctx.lineTo(-1.05, -0.55);
  ctx.lineTo(-0.95, -0.15);
  ctx.fill();
  if (wings) {
    ctx.fillStyle = '#c9cdd4';
    ctx.beginPath();
    ctx.moveTo(0.25, 0.14);
    ctx.lineTo(-0.2, 1.15);
    ctx.lineTo(-0.38, 1.15);
    ctx.lineTo(-0.25, 0.14);
    ctx.moveTo(0.25, -0.14);
    ctx.lineTo(-0.2, -1.15);
    ctx.lineTo(-0.38, -1.15);
    ctx.lineTo(-0.25, -0.14);
    ctx.fill();
  }
  // Body: a rounded white tube.
  const body = ctx.createLinearGradient(0, -0.17, 0, 0.17);
  body.addColorStop(0, '#9da1a8');
  body.addColorStop(0.35, '#ffffff');
  body.addColorStop(1, '#8a8e96');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-1.05, -0.16);
  ctx.lineTo(0.55, -0.16);
  ctx.quadraticCurveTo(1.05, -0.12, 1.15, 0);
  ctx.quadraticCurveTo(1.05, 0.12, 0.55, 0.16);
  ctx.lineTo(-1.05, 0.16);
  ctx.closePath();
  ctx.fill();
  // Coloured bands, a dark seeker in the nose, the nozzle.
  ctx.fillStyle = band;
  ctx.fillRect(0.3, -0.165, 0.16, 0.33);
  ctx.fillRect(-0.45, -0.165, 0.1, 0.33);
  ctx.fillStyle = '#2a2d33';
  ctx.beginPath();
  ctx.moveTo(0.95, -0.08);
  ctx.quadraticCurveTo(1.12, 0, 0.95, 0.08);
  ctx.fill();
  ctx.fillRect(-1.12, -0.12, 0.1, 0.24);
  ctx.restore();
}

/** Things in flight (world metres): smoke trails, missiles (red / pink bands, the blue one high up), explosions. */
export function drawRockets(ctx: CanvasRenderingContext2D, view: ItemView, time: number): void {
  // Trails: puffs that spread out and fade.
  for (const p of fx.puffs) {
    const t = (time - p.t) / PUFF_LIFE;
    if (t < 0 || t >= 1) continue;
    ctx.fillStyle = p.blue ? `rgba(205, 220, 255, ${0.42 * (1 - t)})` : `rgba(225, 225, 220, ${0.5 * (1 - t)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 0.35 + 1.6 * Math.sqrt(t), 0, Math.PI * 2);
    ctx.fill();
  }
  for (const m of view.rockets) {
    const blue = m.kind === 'blue';
    // Its shadow on the road (the blue one flies high, so its shadow falls further off).
    const lift = blue ? 2.2 : 0.6;
    ctx.save();
    ctx.translate(m.x + lift * 0.6, m.y + lift * 0.6);
    ctx.rotate(m.heading);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, blue ? 1.7 : 1.1, blue ? 1.0 : 0.25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.heading);
    drawMissile(ctx, ITEM_INFO[m.kind].color, time, blue ? 1.45 : 1, blue);
    ctx.restore();
  }
  // Explosions: a white flash, a fireball rolling into dark smoke, sparks flying out.
  for (const b of fx.blasts) {
    const t = (time - b.t) / BLAST_LIFE;
    if (t < 0 || t >= 1) continue;
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.oil) {
      // Oil thrown up by the tyres: dark spatter.
      ctx.fillStyle = `rgba(15, 12, 8, ${0.8 * (1 - t)})`;
      for (let k = 0; k < 12; k++) {
        const a = hash(b.seed + k) * Math.PI * 2;
        const r = (1 + 5 * hash(b.seed + k * 2.3)) * Math.sqrt(t * 3);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      continue;
    }
    const s = b.size;
    const smokeR = s * (2 + 5 * Math.sqrt(t));
    ctx.fillStyle = `rgba(45, 42, 40, ${0.6 * (1 - t)})`;
    blobPath(ctx, smokeR, smokeR, b.seed + Math.floor(t * 4), 0.15, 12);
    ctx.fill();
    if (t < 0.55) {
      const u = t / 0.55;
      const fireR = s * (1.5 + 3.5 * Math.sqrt(u));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, fireR);
      g.addColorStop(0, `rgba(255, 250, 220, ${1 - u})`);
      g.addColorStop(0.35, `rgba(255, 170, 40, ${0.95 * (1 - u)})`);
      g.addColorStop(0.75, `rgba(210, 60, 10, ${0.7 * (1 - u)})`);
      g.addColorStop(1, 'rgba(120, 30, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, fireR, 0, Math.PI * 2);
      ctx.fill();
    }
    if (t < 0.12) {
      ctx.fillStyle = `rgba(255, 255, 255, ${1 - t / 0.12})`;
      ctx.beginPath();
      ctx.arc(0, 0, s * 6 * (t / 0.12), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = `rgba(255, 200, 90, ${1 - t})`;
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    for (let k = 0; k < 14; k++) {
      const a = hash(b.seed + k * 7.7) * Math.PI * 2;
      const r = s * (2 + 16 * hash(b.seed + k * 1.9)) * t;
      ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.lineTo(Math.cos(a) * (r + 1.2), Math.sin(a) * (r + 1.2));
    }
    ctx.stroke();
    ctx.restore();
  }
}

/** A dashed line between two cars: a hook (green) or a magnet (blue). */
export function drawTether(ctx: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.5;
  ctx.setLineDash([1.5, 1]);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

/** Effects around a car (world metres): a shield bubble, lightning sparks, oil spin marks. */
export function drawCarEffects(ctx: CanvasRenderingContext2D, s: ItemState, x: number, y: number, time: number): void {
  if (s.shield > 0) {
    ctx.save();
    ctx.globalAlpha = s.shield < 2 && Math.sin(time * 20) > 0 ? 0.2 : 0.5;
    ctx.strokeStyle = ITEM_INFO.shield.color;
    ctx.fillStyle = 'rgba(127, 219, 255, 0.12)';
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    ctx.arc(x, y, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  if (s.zap > 0) {
    ctx.save();
    ctx.strokeStyle = ITEM_INFO.lightning.color;
    ctx.lineWidth = 0.35;
    for (let k = 0; k < 3; k++) {
      const a = time * 7 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 2, y + Math.sin(a) * 2);
      ctx.lineTo(x + Math.cos(a + 0.3) * 3, y + Math.sin(a + 0.3) * 3);
      ctx.lineTo(x + Math.cos(a - 0.1) * 3.6, y + Math.sin(a - 0.1) * 3.6);
      ctx.lineTo(x + Math.cos(a + 0.2) * 4.6, y + Math.sin(a + 0.2) * 4.6);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (s.slip > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(25, 20, 14, 0.7)';
    ctx.lineWidth = 0.3;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, time * 9, time * 9 + Math.PI * 1.2);
    ctx.stroke();
    ctx.restore();
  }
}

/** A simple picture of each item, centred at (0, 0), about `s` px across. */
function drawIcon(ctx: CanvasRenderingContext2D, item: ItemKind, s: number, time: number): void {
  const color = item === 'star' ? rainbowColor(time, 'icon') : ITEM_INFO[item].color;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.07 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const rocket = (dx: number, dy: number, k: number, body: string) => {
    ctx.save();
    ctx.translate(dx * s, dy * s);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = body;
    ctx.fillRect(-0.3 * s * k, -0.1 * s * k, 0.45 * s * k, 0.2 * s * k);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0.15 * s * k, -0.1 * s * k);
    ctx.lineTo(0.35 * s * k, 0);
    ctx.lineTo(0.15 * s * k, 0.1 * s * k);
    ctx.fill();
    ctx.fillStyle = '#ffb000';
    ctx.beginPath();
    ctx.moveTo(-0.3 * s * k, -0.07 * s * k);
    ctx.lineTo(-0.45 * s * k, 0);
    ctx.lineTo(-0.3 * s * k, 0.07 * s * k);
    ctx.fill();
    ctx.restore();
  };
  const star = (r1: number, r2: number, points: number) => {
    ctx.beginPath();
    for (let k = 0; k < points * 2; k++) {
      const r = (k % 2 === 0 ? r1 : r2) * s;
      const a = -Math.PI / 2 + (k * Math.PI) / points;
      if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  };
  switch (item) {
    case 'boost':
      // Chevrons: >>
      for (const dx of [-0.22, 0.12]) {
        ctx.moveTo((dx - 0.15) * s, -0.3 * s);
        ctx.lineTo((dx + 0.15) * s, 0);
        ctx.lineTo((dx - 0.15) * s, 0.3 * s);
        ctx.lineTo((dx - 0.05) * s, 0.3 * s);
        ctx.lineTo((dx + 0.25) * s, 0);
        ctx.lineTo((dx - 0.05) * s, -0.3 * s);
        ctx.closePath();
      }
      ctx.fill();
      break;
    case 'rocket':
    case 'homing':
      rocket(0, 0, 1, color);
      if (item === 'homing') {
        // A target ring.
        ctx.lineWidth = 0.04 * s;
        ctx.beginPath();
        ctx.arc(0.22 * s, -0.22 * s, 0.12 * s, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    case 'triple':
      rocket(-0.18, 0.14, 0.6, color);
      rocket(0, 0, 0.6, color);
      rocket(0.18, -0.14, 0.6, color);
      break;
    case 'blue':
      star(0.36, 0.22, 6);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 0.12 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'hook':
      ctx.moveTo(0, -0.32 * s);
      ctx.lineTo(0, 0.1 * s);
      ctx.arc(-0.13 * s, 0.1 * s, 0.13 * s, 0, Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -0.32 * s, 0.06 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'magnet':
      // A U magnet with red tips.
      ctx.lineWidth = 0.12 * s;
      ctx.lineCap = 'butt';
      ctx.arc(0, 0, 0.2 * s, Math.PI, 0, true);
      ctx.moveTo(-0.2 * s, 0);
      ctx.lineTo(-0.2 * s, -0.22 * s);
      ctx.moveTo(0.2 * s, 0);
      ctx.lineTo(0.2 * s, -0.22 * s);
      ctx.stroke();
      ctx.fillStyle = '#ff4136';
      ctx.fillRect(-0.26 * s, -0.32 * s, 0.12 * s, 0.1 * s);
      ctx.fillRect(0.14 * s, -0.32 * s, 0.12 * s, 0.1 * s);
      break;
    case 'lightning':
      ctx.moveTo(0.08 * s, -0.36 * s);
      ctx.lineTo(-0.16 * s, 0.04 * s);
      ctx.lineTo(0.0, 0.04 * s);
      ctx.lineTo(-0.08 * s, 0.36 * s);
      ctx.lineTo(0.18 * s, -0.06 * s);
      ctx.lineTo(0.02 * s, -0.06 * s);
      ctx.closePath();
      ctx.fill();
      break;
    case 'teleport':
      ctx.lineWidth = 0.05 * s;
      for (const r of [0.1, 0.2, 0.3]) {
        ctx.beginPath();
        ctx.arc(0, 0, r * s, time * 3 * (r * 10), time * 3 * (r * 10) + Math.PI * 1.4);
        ctx.stroke();
      }
      break;
    case 'star':
      star(0.38, 0.16, 5);
      break;
    case 'shield':
      ctx.moveTo(0, -0.34 * s);
      ctx.lineTo(0.28 * s, -0.22 * s);
      ctx.quadraticCurveTo(0.26 * s, 0.18 * s, 0, 0.34 * s);
      ctx.quadraticCurveTo(-0.26 * s, 0.18 * s, -0.28 * s, -0.22 * s);
      ctx.closePath();
      ctx.fill();
      break;
    case 'ghost':
      ctx.arc(0, -0.08 * s, 0.24 * s, Math.PI, 0);
      ctx.lineTo(0.24 * s, 0.3 * s);
      for (let k = 0; k < 4; k++) ctx.lineTo((0.24 - (k + 0.5) * 0.12) * s, (k % 2 ? 0.3 : 0.2) * s);
      ctx.lineTo(-0.24 * s, 0.3 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#222';
      ctx.beginPath();
      ctx.arc(-0.09 * s, -0.08 * s, 0.05 * s, 0, Math.PI * 2);
      ctx.arc(0.09 * s, -0.08 * s, 0.05 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'oil':
      // A drop of oil.
      ctx.moveTo(0, -0.34 * s);
      ctx.bezierCurveTo(0.12 * s, -0.12 * s, 0.26 * s, 0.02 * s, 0.26 * s, 0.12 * s);
      ctx.arc(0, 0.12 * s, 0.26 * s, 0, Math.PI);
      ctx.bezierCurveTo(-0.26 * s, 0.02 * s, -0.12 * s, -0.12 * s, 0, -0.34 * s);
      ctx.fill();
      break;
    case 'barrier':
      // Three tyres.
      for (const dx of [-0.24, 0, 0.24]) {
        ctx.beginPath();
        ctx.arc(dx * s, 0, 0.11 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.035 * s;
      for (const dx of [-0.24, 0, 0.24]) {
        ctx.beginPath();
        ctx.arc(dx * s, 0, 0.06 * s, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    case 'mine':
      star(0.32, 0.2, 8);
      ctx.fillStyle = '#222';
      ctx.beginPath();
      ctx.arc(0, 0, 0.16 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'smoke':
      for (const [dx, dy, r] of [
        [-0.14, 0.06, 0.16],
        [0.1, 0.08, 0.18],
        [0, -0.1, 0.2],
      ]) {
        ctx.beginPath();
        ctx.arc(dx * s, dy * s, r * s, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'tyres':
      ctx.fillStyle = '#151515';
      ctx.arc(0, 0, 0.32 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.lineWidth = 0.06 * s;
      ctx.arc(0, 0, 0.22 * s, 0, Math.PI * 2);
      ctx.stroke();
      break;
  }
}

/** The item slot (CSS px), top centre-left: what you hold (and how many shots) and the key to use it. */
export function drawItemSlot(ctx: CanvasRenderingContext2D, held: ItemKind | null, charges: number, width: number, time: number): void {
  const size = 64;
  const x = Math.max(12, width / 2 - 250);
  const y = 12;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x, y, size, size);
  ctx.lineWidth = 2;
  ctx.strokeStyle = held ? ITEM_INFO[held].color : '#666';
  ctx.strokeRect(x, y, size, size);
  if (held) {
    ctx.save();
    ctx.translate(x + size / 2, y + size / 2 - 4);
    drawIcon(ctx, held, size, time);
    ctx.restore();
    if (charges > 1) {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`×${charges}`, x + size - 4, y + 15);
    }
  }
  ctx.fillStyle = held ? '#ffffff' : '#888';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(held ? 'E to use' : 'no item', x + size / 2, y + size - 5);
  if (held) {
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(ITEM_INFO[held].name, x + size + 8, y + 20);
  }
  ctx.restore();
}
