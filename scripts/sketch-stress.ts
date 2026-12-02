/**
 * How often freehand drawings come out drivable: random complex shapes (wiggles, loops,
 * crossings, spirals) through the "Draw a track" pipeline. `npx tsx scripts/sketch-stress.ts [count] [seed]`
 */
import { SKETCH, fixSketch, type Pt } from '../src/track/sketch';

export function randomDrawing(seed: number): Pt[] {
  let s = seed * 9301 + 49297;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  if (seed % 2 === 0) {
    // A twisty polygon: 7-14 corners anywhere in the box (crosses itself often), drawn by a shaky hand.
    const k = 7 + Math.floor(rnd() * 8);
    const corners: Pt[] = [];
    for (let i = 0; i < k; i++) corners.push([rnd() * 800, rnd() * 500]);
    const out: Pt[] = [];
    for (let i = 0; i < k; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % k];
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3);
      for (let j = 0; j < steps; j++) out.push([a[0] + ((b[0] - a[0]) * j) / steps + (rnd() - 0.5) * 4, a[1] + ((b[1] - a[1]) * j) / steps + (rnd() - 0.5) * 4]);
    }
    return out.slice(0, out.length - 4);
  }
  // A smooth closed curve: a few harmonics (some high, for loops and crossings), in a 800x500 box.
  const terms: [number, number, number, number][] = [];
  const k = 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < k; i++) terms.push([1 + Math.floor(rnd() * 5), rnd() * (i ? 0.5 : 1), rnd() * 6.28, rnd() * 6.28]);
  const raw: Pt[] = [];
  for (let i = 0; i < 600; i++) {
    const t = (i / 600) * Math.PI * 2;
    let x = Math.cos(t);
    let y = Math.sin(t) * 0.7;
    for (const [f, a, px, py] of terms) {
      x += a * Math.cos(f * t + px) * 0.6;
      y += a * Math.sin(f * t + py) * 0.6;
    }
    raw.push([x * 250 + (rnd() - 0.5) * 3, y * 250 + (rnd() - 0.5) * 3]);
  }
  return raw.slice(0, 590);
}

if (process.argv[1]?.includes("sketch-stress") && process.argv[2] !== "why") main();
function main() {
const count = Number(process.argv[2] ?? 60);
const seed0 = Number(process.argv[3] ?? 1);
const tally = new Map<string, number>();
let slow = 0;
let total = 0;
for (let i = 0; i < count; i++) {
  const t0 = performance.now();
  const r = fixSketch(randomDrawing(seed0 + i), SKETCH.defaultLength);
  const ms = performance.now() - t0;
  total += ms;
  slow = Math.max(slow, ms);
  const key = r.ok ? (r.fixes.length ? 'fixed' : 'ok') : `refused:${r.result.problems.map((p) => p.kind).join(',') || 'start'}`;
  tally.set(key, (tally.get(key) ?? 0) + 1);
  if (process.argv.includes('-v')) console.log(seed0 + i, key, r.fixes.join(' | '), `${ms.toFixed(0)} ms`, `${(r.result.length / 1000).toFixed(2)} km`);
}
console.log([...tally].sort().map(([k, v]) => `${k}: ${v}`).join('\n'));
console.log(`mean ${(total / count).toFixed(0)} ms, slowest ${slow.toFixed(0)} ms`);
}

/** Why a drawing has no start: `npx tsx scripts/sketch-stress.ts why <seed>` */
if (process.argv[2] === 'why') {
  const { sketchToCircuit, startCandidates, startAt, drawnBridges, startOnBridge } = await import('../src/track/sketch');
  const { Track } = await import('../src/track/track');
  for (const L of [2600, 4000]) {
    const r = sketchToCircuit(randomDrawing(Number(process.argv[3])), L);
    console.log(L, 'problems', r.problems.map((p) => p.kind));
    for (const idx of startCandidates(r.points).slice(0, 5)) {
      const t = new Track({ name: '', width: 21, points: startAt(r.points, idx), bridges: drawnBridges(r.points.length, idx, false) });
      console.log(' start', idx, 'pit', !!t.pit, 'onBridge', startOnBridge(t), 'bridges', t.bridges.length);
    }
  }
}
