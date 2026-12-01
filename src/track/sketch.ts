import { BRIDGE_HEIGHT, Track } from './track';
import type { DrsZone, ElevationDef, PitDef, SceneryDef, TrackDef } from './types';

/**
 * "Draw a track": a freehand outline becomes a circuit that drives like the real ones.
 * The stroke is evened out, scaled to the lap length asked for, its wobbly straights made
 * straight, corners no tighter than real hairpins, and parts that run too close pushed apart.
 * Where it crosses itself, the stretch drawn later goes over on a bridge (several at one spot
 * stack up, see Track's applyElevation).
 * Then the player picks the start line, the pit side and the DRS zones within the same limits
 * the real circuits keep. Pure geometry: tested in sketch.test.ts, drawn by app/drawTrack.ts.
 */

export type Pt = [number, number];

/** The limits, from the real circuits (half scale): laps 1.8-4.7 km, hairpins 13-33 m radius, 2-4 DRS zones of 115-880 m. */
export const SKETCH = {
  minLength: 1800,
  maxLength: 4000,
  defaultLength: 2600,
  width: 21,
  /** Tightest corner (m, centreline radius): real circuits' hairpins at half scale are 15-19 m. */
  minRadius: 16,
  /** Closest two parts of the lap may run (centre to centre, m): road, kerbs and a wall between. */
  minGap: 33,
  maxDrsZones: 3,
  minDrsLength: 150,
  maxDrsLength: 700,
  /** Detection is this far before the zone opens (as on the real circuits' files). */
  drsDetect: 100,
  /** Shallowest crossing (degrees): any flatter and the two roads run alongside each other under the bridge. */
  minCrossAngle: 35,
} as const;

/** Spacing (m) the loop is worked on at, and of the control points handed to the track. */
const STEP = 4;
const CONTROL_STEP = 12;

export interface SketchProblem {
  /** shallow: crossing at too flat an angle; bridge: crossings too close together (or a loop too tight) to bridge. */
  kind: 'shallow' | 'bridge' | 'close' | 'short';
  x: number;
  y: number;
}

export interface SketchResult {
  /** The circuit's centreline (closed, in driving order, metres), at CONTROL_STEP spacing. */
  points: Pt[];
  length: number;
  /** What stops it being a track (shown where it is; the player redraws). */
  problems: SketchProblem[];
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

function perimeter(p: Pt[]): number {
  let L = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    L += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return L;
}

/** `count` points evenly spaced round a closed polyline. */
export function resampleLoop(p: Pt[], count: number): Pt[] {
  const L = perimeter(p);
  const out: Pt[] = [];
  let seg = 0;
  let segStart = 0;
  let segLen = Math.hypot(p[1 % p.length][0] - p[0][0], p[1 % p.length][1] - p[0][1]);
  for (let k = 0; k < count; k++) {
    const at = (k / count) * L;
    while (segStart + segLen < at && seg < p.length - 1) {
      segStart += segLen;
      seg++;
      const b = p[(seg + 1) % p.length];
      segLen = Math.hypot(b[0] - p[seg][0], b[1] - p[seg][1]);
    }
    const a = p[seg];
    const b = p[(seg + 1) % p.length];
    const t = segLen > 0 ? (at - segStart) / segLen : 0;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** Gaussian smoothing round the loop (sigma in samples). */
function smoothLoop(p: Pt[], sigma: number): Pt[] {
  const n = p.length;
  const r = Math.ceil(sigma * 3);
  const w: number[] = [];
  for (let k = -r; k <= r; k++) w.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const sum = w.reduce((a, b) => a + b, 0);
  return p.map((_, i) => {
    let x = 0;
    let y = 0;
    for (let k = -r; k <= r; k++) {
      const q = p[wrap(i + k, n)];
      x += q[0] * w[k + r];
      y += q[1] * w[k + r];
    }
    return [x / sum, y / sum];
  });
}

/** Scale about the centroid so the loop is `length` long. */
function scaleTo(p: Pt[], length: number): Pt[] {
  const f = length / perimeter(p);
  const cx = p.reduce((a, q) => a + q[0], 0) / p.length;
  const cy = p.reduce((a, q) => a + q[1], 0) / p.length;
  return p.map(([x, y]) => [(x - cx) * f, (y - cy) * f]);
}

/** Curvature (1/m) at i from the circle through i-k, i, i+k (unsigned). */
function curvatureAt(p: Pt[], i: number, k: number): number {
  const n = p.length;
  const a = p[wrap(i - k, n)];
  const b = p[i];
  const c = p[wrap(i + k, n)];
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const d = ab * bc * ca;
  return d > 1e-9 ? (2 * cross) / d : 0;
}

/**
 * Hand-drawn straights wobble: any stretch of 100 m or more that turns less than ~12 degrees
 * over every 60 m is laid on the straight line between its ends (eased in at each end).
 */
function straighten(p: Pt[]): Pt[] {
  const n = p.length;
  const half = Math.round(30 / STEP);
  const heading = (i: number) => {
    const a = p[wrap(i, n)];
    const b = p[wrap(i + 1, n)];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  const turn = (i: number) => {
    let d = heading(i + half) - heading(i - half);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return Math.abs(d);
  };
  const flat = p.map((_, i) => turn(i) < 0.2);
  const start = flat.indexOf(false);
  if (start < 0) return p;
  const out = p.map((q) => [...q] as Pt);
  const minRun = Math.round(100 / STEP);
  const ease = Math.round(16 / STEP);
  let k = 0;
  while (k < n) {
    const i = wrap(start + k, n);
    if (!flat[i]) {
      k++;
      continue;
    }
    let len = 0;
    while (len < n && flat[wrap(i + len, n)]) len++;
    if (len >= minRun) {
      // The run's ends sit a little inside the corners either side.
      const a = p[wrap(i, n)];
      const b = p[wrap(i + len - 1, n)];
      for (let j = 0; j < len; j++) {
        const t = j / (len - 1);
        const w = Math.min(1, j / ease, (len - 1 - j) / ease);
        const q = p[wrap(i + j, n)];
        const lx = a[0] + (b[0] - a[0]) * t;
        const ly = a[1] + (b[1] - a[1]) * t;
        out[wrap(i + j, n)] = [q[0] + (lx - q[0]) * w, q[1] + (ly - q[1]) * w];
      }
    }
    k += len;
  }
  return out;
}

/** Round off any corner tighter than the minimum radius (only those points move). */
function limitCurvature(p: Pt[], minRadius: number, rounds = 300): Pt[] {
  const n = p.length;
  const out = p.map((q) => [...q] as Pt);
  const kmax = 1 / minRadius;
  const span = Math.max(1, Math.round(8 / STEP));
  for (let r = 0; r < rounds; r++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      if (curvatureAt(out, i, span) <= kmax) continue;
      moved = true;
      // Pull this point and its neighbours a little towards their neighbours.
      for (let j = -1; j <= 1; j++) {
        const m = wrap(i + j, n);
        const a = out[wrap(m - 1, n)];
        const b = out[wrap(m + 1, n)];
        const w = j === 0 ? 0.5 : 0.25;
        out[m] = [out[m][0] + ((a[0] + b[0]) / 2 - out[m][0]) * w, out[m][1] + ((a[1] + b[1]) / 2 - out[m][1]) * w];
      }
    }
    if (!moved) break;
  }
  return out;
}

/** Pairs of points far apart round the lap but close on the ground (closer than `gap`). */
function closePairs(p: Pt[], gap: number, skip: (i: number, j: number) => boolean = () => false): [number, number, number][] {
  const n = p.length;
  const cell = gap;
  const grid = new Map<string, number[]>();
  p.forEach((q, i) => {
    const key = `${Math.floor(q[0] / cell)},${Math.floor(q[1] / cell)}`;
    let list = grid.get(key);
    if (!list) grid.set(key, (list = []));
    list.push(i);
  });
  // Along the lap, two points this far apart must not be closer than the gap (a hairpin's two
  // sides are exactly that close at the apex, so allow a half circle of the gap's size).
  const minApart = Math.round(Math.max(150, (Math.PI * gap) / 1.2) / STEP);
  const out: [number, number, number][] = [];
  p.forEach((q, i) => {
    const cx = Math.floor(q[0] / cell);
    const cy = Math.floor(q[1] / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (j <= i) continue;
          const apart = Math.min(j - i, n - (j - i));
          if (apart < minApart) continue;
          const d = Math.hypot(p[j][0] - q[0], p[j][1] - q[1]);
          if (d < gap && !skip(i, j)) out.push([i, j, d]);
        }
      }
    }
  });
  return out;
}

/** Push parts of the lap that run too close apart, keeping the line smooth. */
function separate(p: Pt[], gap: number, rounds = 80): Pt[] {
  let out = p.map((q) => [...q] as Pt);
  const n = out.length;
  // Where the lap crosses itself the two roads meet on purpose (a bridge): leave them be.
  const skip = nearCrossing(crossings(out), n, gap);
  for (let r = 0; r < rounds; r++) {
    const pairs = closePairs(out, gap * 1.04, skip);
    if (!pairs.length) break;
    const push = out.map(() => [0, 0, 0]);
    for (const [i, j, d] of pairs) {
      const dx = (out[j][0] - out[i][0]) / (d || 1);
      const dy = (out[j][1] - out[i][1]) / (d || 1);
      const f = (gap * 1.04 - d) / 2;
      push[i][0] -= dx * f;
      push[i][1] -= dy * f;
      push[i][2]++;
      push[j][0] += dx * f;
      push[j][1] += dy * f;
      push[j][2]++;
    }
    // Spread each push over its neighbours, so a stretch moves, not a single point.
    const spread = 6;
    const moved = out.map((q) => [...q] as Pt);
    for (let i = 0; i < n; i++) {
      if (!push[i][2]) continue;
      const px = push[i][0] / push[i][2];
      const py = push[i][1] / push[i][2];
      for (let k = -spread; k <= spread; k++) {
        const w = 0.5 * (1 + Math.cos((Math.PI * k) / (spread + 1)));
        const m = wrap(i + k, n);
        moved[m][0] += px * w * 0.5;
        moved[m][1] += py * w * 0.5;
      }
    }
    out = moved;
  }
  return out;
}

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(a, b, c);
  const d2 = o(a, b, d);
  const d3 = o(c, d, a);
  const d4 = o(c, d, b);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

interface Crossing {
  i: number;
  j: number;
  x: number;
  y: number;
  /** Sine of the angle between the two roads. */
  sin: number;
}

/** Where the loop crosses itself (each becomes a bridge). */
function crossings(p: Pt[]): Crossing[] {
  const n = p.length;
  const out: Crossing[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = p[j];
      const d = p[(j + 1) % n];
      if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0])) continue;
      if (Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
      if (!segmentsCross(a, b, c, d)) continue;
      // The angle over a few points either side, not the hand's last wobble.
      const dir = (k: number) => {
        const u = p[wrap(k - 3, n)];
        const v = p[wrap(k + 4, n)];
        const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1;
        return [(v[0] - u[0]) / l, (v[1] - u[1]) / l];
      };
      const [ux, uy] = dir(i);
      const [vx, vy] = dir(j);
      out.push({ i, j, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, sin: Math.abs(ux * vy - uy * vx) });
    }
  }
  return out;
}

/**
 * Pairs of points (i, j) that are close only because their roads cross there: each within
 * reach of the crossing, which is longer the shallower the crossing.
 */
function nearCrossing(cs: Crossing[], n: number, gap: number): (i: number, j: number) => boolean {
  const apart = (a: number, b: number) => Math.min(Math.abs(a - b), n - Math.abs(a - b));
  const reach = cs.map((c) => Math.ceil(gap / Math.max(0.3, c.sin) / STEP) + 3);
  return (i, j) => cs.some((c, k) => (apart(i, c.i) <= reach[k] && apart(j, c.j) <= reach[k]) || (apart(i, c.j) <= reach[k] && apart(j, c.i) <= reach[k]));
}

/**
 * Turn a freehand stroke (any units, e.g. screen pixels; driving order is the drawing order)
 * into a circuit centreline `length` metres long.
 */
export function sketchToCircuit(stroke: Pt[], length: number = SKETCH.defaultLength): SketchResult {
  const L = Math.max(SKETCH.minLength, Math.min(SKETCH.maxLength, length));
  // Drop repeated points; too few, or a scribble enclosing almost nothing, isn't a circuit.
  const clean: Pt[] = [];
  for (const q of stroke) {
    const last = clean[clean.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-6) clean.push([q[0], q[1]]);
  }
  const drawn = clean.length >= 8 ? perimeter(clean) : 0;
  const xs = clean.map((q) => q[0]);
  const ys = clean.map((q) => q[1]);
  const thin = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (clean.length < 8 || thin < 0.04 * drawn) {
    const c = clean[0] ?? [0, 0];
    return { points: [], length: 0, problems: [{ kind: 'short', x: c[0], y: c[1] }] };
  }
  // Even out the hand's jitter on a coarse loop, then work at metre scale.
  let p = smoothLoop(resampleLoop(clean, 240), 1.6);
  const n = Math.round(L / STEP);
  p = resampleLoop(scaleTo(p, L), n);
  for (let pass = 0; pass < 3; pass++) {
    p = straighten(p);
    p = limitCurvature(p, SKETCH.minRadius);
    p = separate(p, SKETCH.minGap);
    p = limitCurvature(p, SKETCH.minRadius);
    p = resampleLoop(scaleTo(smoothLoop(p, 0.8), L), n);
  }
  p = limitCurvature(p, SKETCH.minRadius * 1.05);
  const cross = crossings(p);
  const minSin = Math.sin((SKETCH.minCrossAngle * Math.PI) / 180);
  const problems: SketchProblem[] = [
    ...cross.filter((c) => c.sin < minSin).map((c) => ({ kind: 'shallow' as const, x: c.x, y: c.y })),
    ...dedupe(closePairs(p, SKETCH.minGap * 0.9, nearCrossing(cross, p.length, SKETCH.minGap * 0.9)).map(([i, j]) => [(p[i][0] + p[j][0]) / 2, (p[i][1] + p[j][1]) / 2] as Pt)).map(([x, y]) => ({ kind: 'close' as const, x, y })),
  ];
  const points = resampleLoop(p, Math.round(perimeter(p) / CONTROL_STEP));
  if (cross.length && !problems.length) problems.push(...bridgeProblems(points));
  return { points, length: perimeter(points), problems };
}

/** Steepest a bridge's ramp may be (rise per metre; Eau Rouge is ~0.17 at full size). */
const MAX_RAMP = 0.1;

/**
 * Every crossing must get a bridge that clears the road underneath, on ramps a car can drive:
 * crossings too close together along a stretch, or a loop too tight to climb out of, can't.
 */
function bridgeProblems(points: Pt[]): SketchProblem[] {
  const track = new Track({ name: '', width: SKETCH.width, points, bridges: { from: 0 } });
  const ss = track.samples;
  const n = ss.length;
  const bad: Pt[] = [];
  for (const b of track.bridges) {
    const lower = ss[b.lower];
    let steep = false;
    for (let k = -200; k <= 200 && !steep; k++) steep = Math.abs(ss[(((b.upper + k) % n) + n) % n].grade) > MAX_RAMP;
    if (ss[b.upper].z - lower.z < BRIDGE_HEIGHT - 0.5 || steep) bad.push([lower.x, lower.y]);
  }
  return dedupe(bad).map(([x, y]) => ({ kind: 'bridge' as const, x, y }));
}

/** One marker per place (points within 40 m count as one). */
function dedupe(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const q of pts) if (!out.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 40)) out.push(q);
  return out;
}

/** The loop started from point `index` (it becomes the start/finish line), optionally driven the other way. */
export function startAt(points: Pt[], index: number, reverse = false): Pt[] {
  const n = points.length;
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) out.push(points[wrap(reverse ? index - k : index + k, n)]);
  return out;
}

/**
 * The best place for the start line: on the longest straight, two thirds of the way along, so
 * the grid has straight road behind it and the pit lane room either side.
 */
export function bestStart(points: Pt[]): number {
  return startCandidates(points)[0] ?? 0;
}

/** Start line spots, best first: two thirds along each straight, the longest first. */
export function startCandidates(points: Pt[]): number[] {
  const n = points.length;
  const span = Math.max(1, Math.round(16 / CONTROL_STEP));
  const straight = points.map((_, i) => curvatureAt(points, i, span) < 1 / 150);
  const first = straight.indexOf(false);
  if (first < 0) return [0];
  const runs: { at: number; len: number }[] = [];
  let k = 0;
  while (k < n) {
    const i = wrap(first + k, n);
    if (!straight[i]) {
      k++;
      continue;
    }
    let len = 0;
    while (len < n && straight[wrap(i + len, n)]) len++;
    runs.push({ at: i, len });
    k += len;
  }
  return runs.sort((a, b) => b.len - a.len).map((r) => wrap(r.at + Math.floor((r.len * 2) / 3), n));
}

/** The pen started at control point 0: where that is once the lap starts at `startIdx` (maybe reversed). */
export function drawnBridges(count: number, startIdx: number, reverse: boolean): { from: number; reverse?: boolean } {
  return reverse ? { from: wrap(startIdx, count), reverse: true } : { from: wrap(count - startIdx, count) };
}

/** The grid, the line and the pit lane must be on the ground, clear of bridges and the roads under them. */
export function startOnBridge(track: Track): boolean {
  if (!track.bridges.length) return false;
  const L = track.length;
  const ss = track.samples;
  const near = (s: number) => {
    if (track.inRange(s, L - 170, 30)) return true;
    const pit = track.pit;
    return pit !== null && track.inRange(s, pit.entry - 20, pit.exit + 20);
  };
  for (const b of track.bridges) {
    for (let k = -20; k <= 20; k++) if (near(ss[(((b.lower + k) % ss.length) + ss.length) % ss.length].s)) return true;
  }
  // The bridge and its ramps.
  return ss.some((s) => s.z - s.ground > 0.3 && near(s.s));
}

/** Nearest control point to (x, y). */
export function nearestPoint(points: Pt[], x: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  points.forEach((q, i) => {
    const d = Math.hypot(q[0] - x, q[1] - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** Hills: none, a gentle roll, or real climbs and drops (heights every 10 m, looping round the lap). */
export type Hills = 'flat' | 'gentle' | 'hilly';

export function makeElevation(length: number, hills: Hills, seed: number): ElevationDef | undefined {
  if (hills === 'flat') return undefined;
  const m = Math.max(20, Math.round(length / 10));
  const step = length / m;
  // A few waves round the lap: whole numbers of them, so the lap ends where it began.
  const amps = hills === 'gentle' ? [3.5, 1.6, 0.8] : [9, 4.5, 2.2];
  const rnd = (k: number) => {
    const s = Math.sin((seed + 1) * 12.9898 + k * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const heights: number[] = [];
  for (let i = 0; i < m; i++) {
    const t = (i / m) * Math.PI * 2;
    let h = 0;
    amps.forEach((a, k) => (h += a * Math.sin((k + 1) * t + rnd(k) * Math.PI * 2)));
    heights.push(Math.round(h * 100) / 100);
  }
  return { step, heights };
}

/** Looks for the 3D view and the trees: picked in the last step. */
export const SETTINGS: { id: string; name: string; scenery: SceneryDef }[] = [
  { id: 'country', name: 'Countryside', scenery: { land: 'green', flora: 'temperate' } },
  { id: 'forest', name: 'Forest', scenery: { land: 'forest', flora: 'pine' } },
  { id: 'alps', name: 'Mountains', scenery: { land: 'forest', flora: 'alpine', alps: true } },
  { id: 'coast', name: 'Coast at sunset', scenery: { land: 'green', flora: 'mediterranean', sky: 'dusk', sea: 'S' } },
  { id: 'desert', name: 'Desert', scenery: { land: 'desert', flora: 'desert' } },
  { id: 'city', name: 'City at night', scenery: { land: 'green', flora: 'mediterranean', sky: 'night', city: true } },
];

/** What a drawn circuit's DRS zone needs (null if fine). */
export function drsProblem(track: Track, zone: { start: number; end: number }, others: { start: number; end: number }[]): string | null {
  const len = track.forwardDistance(zone.start, zone.end);
  if (len < SKETCH.minDrsLength) return `Too short: DRS zones are at least ${SKETCH.minDrsLength} m`;
  if (len > SKETCH.maxDrsLength) return `Too long: DRS zones are at most ${SKETCH.maxDrsLength} m`;
  const n = track.samples.length;
  const step = track.length / n;
  for (let s = 0; s <= len; s += step * 2) {
    const sample = track.samples[Math.floor(((zone.start + s) % track.length) / step) % n];
    if (Math.abs(sample.curvature) > 1 / 220) return 'DRS zones must be on a straight (this one goes through a corner)';
  }
  for (const o of others) {
    const olen = track.forwardDistance(o.start, o.end);
    if (track.forwardDistance(o.start, zone.start) < olen + SKETCH.drsDetect || track.forwardDistance(zone.start, o.start) < len + SKETCH.drsDetect) {
      return 'Too close to another DRS zone';
    }
  }
  return null;
}

export function drsZone(track: Track, start: number, end: number): DrsZone {
  const w = (v: number) => ((v % track.length) + track.length) % track.length;
  return { detect: Math.round(w(start - SKETCH.drsDetect)), start: Math.round(w(start)), end: Math.round(w(end)) };
}

export interface DrawnOptions {
  name: string;
  points: Pt[];
  /** Which stretch goes over where it crosses itself (drawnBridges). */
  bridges?: { from: number; reverse?: boolean };
  pit?: PitDef;
  drsZones?: DrsZone[];
  hills: Hills;
  setting: string;
  seed: number;
}

/** The track file for a drawn circuit (heights fitted to its real length). */
export function drawnTrackDef(o: DrawnOptions): TrackDef {
  const base: TrackDef = { name: o.name, width: SKETCH.width, points: o.points, pit: o.pit, drsZones: o.drsZones, ...(o.bridges ? { bridges: o.bridges } : {}) };
  const length = new Track(base).length;
  const scenery = SETTINGS.find((s) => s.id === o.setting)?.scenery ?? SETTINGS[0].scenery;
  return { ...base, scenery: { ...scenery }, elevation: makeElevation(length, o.hills, o.seed) };
}
