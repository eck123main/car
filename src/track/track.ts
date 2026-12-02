import { SURFACES, type DrsZone, type ElevationDef, type PitDef, type SceneryDef, type Surface, type SurfaceType, type TrackDef } from './types';

/** Width of the kerb band just outside the track edge (m). */
export const KERB_WIDTH = 1.2;
/** Distance between centreline samples (m). */
const SAMPLE_SPACING = 2;
const GRID_CELL = 16;
/** Points this far apart along the lap (m) are on different parts of the track. */
const OTHER_SECTION = 30;
/** When a car's corner strays near another part of the track, look this many samples either side of the car for its own. */
const OWN_SECTION_SAMPLES = 12;
/** A car's position is looked up this many samples either side of where it was last. */
const HINT_SAMPLES = 15;
/** Stretches of track this close (m) to the nearest one count as a tie, settled by heading. */
const HEADING_TIE = 2;
/** Pit lane layout, measured out from the track edge on the pit side (m). */
export const PIT_WALL_OFFSET = 1;
export const PIT_LANE_INNER = 2;
export const PIT_LANE_WIDTH = 8;
/** Open gap in the pit wall at the pit entry and exit (m). */
const PIT_OPENING = 35;
/** The lane surface tapers into the track over this distance before the entry and after the exit (m). */
const PIT_TAPER = 30;

export interface PitLane {
  /** +1 = right of the track, -1 = left. */
  side: 1 | -1;
  /** Lap distances (m) where the pit lane starts and ends. */
  entry: number;
  exit: number;
  /** The pit wall runs between these lap distances; the gaps either side are the way in and out. */
  wallStart: number;
  wallEnd: number;
  /** Lap distance of each pit box (one per car). */
  boxes: number[];
}

/**
 * One centreline sample. "Right"/"left" are relative to the driving direction;
 * the normal (nx, ny) points to the right.
 */
export interface TrackSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  /** Distance along the lap from the start line (m). */
  s: number;
  halfWidth: number;
  /** Smoothed signed curvature (1/m); positive = turning right. */
  curvature: number;
  kerbR: boolean;
  kerbL: boolean;
  /** Distance from centreline to the wall on each side (m). */
  wallR: number;
  wallL: number;
  surfR: SurfaceType;
  surfL: SurfaceType;
  /** Furthest a wall may go on each side before it meets another part of the track. */
  maxWallR: number;
  maxWallL: number;
  /** Pit lane alongside (on the pit side). */
  pit: boolean;
  /** How far the pit lane surface reaches beyond the track edge (m): full in the lane, tapering at each end. */
  pitWidth: number;
  /** Pit wall between the track and the pit lane. */
  pitWall: boolean;
  /** Height of the ground (m, real terrain), and of the road (the ground, or a bridge over it). */
  ground: number;
  z: number;
  /** Slope along the driving direction (rise per metre) and its change (1/m: + = dip, - = crest). */
  grade: number;
  vcurv: number;
  /** On a bridge with another part of the track underneath. */
  deck: boolean;
  /**
   * At a crossroads: how far out from the centreline (m) the road's own edge, kerb, run-off and
   * wall may be drawn on each side before they would cover the other road (Infinity elsewhere).
   */
  clearR: number;
  clearL: number;
}

/** How a slope acts on a car: see Track.slope. */
export interface Slope {
  grade: number;
  vcurv: number;
  tx: number;
  ty: number;
}

export interface TrackHit {
  index: number;
  /** Signed lateral offset from the centreline (m); positive = right. */
  d: number;
  s: number;
  sample: TrackSample;
  nx: number;
  ny: number;
}

export interface WallContact {
  /** Unit normal pointing back towards the track. */
  nx: number;
  ny: number;
  depth: number;
}

export class Track {
  readonly name: string;
  readonly samples: TrackSample[];
  readonly length: number;
  readonly drsZones: DrsZone[];
  readonly pit: PitLane | null;
  /** The 3D look and landmarks (from the track file). */
  readonly scenery: SceneryDef | null;
  private readonly grid = new Map<number, number[]>();

  constructor(def: TrackDef) {
    this.name = def.name;
    const pts = resampleClosed(splineClosed(def.points), SAMPLE_SPACING);
    this.length = pts.length * SAMPLE_SPACING;
    this.samples = buildSamples(pts, def.width / 2);
    this.pit = buildPitLane(this.samples, this.length, def.pit);
    this.buildGrid();
    this.fixWallOwnership();
    this.drsZones = def.drsZones ?? findDrsZones(this.samples, this.length);
    this.scenery = def.scenery ?? null;
    // Which stretch goes over where the track crosses itself: the later one, counted from where
    // a drawn track's pen started (and the way it was drawn), or from the start line (Suzuka).
    const over = def.bridges ?? (def.scenery?.landmarks?.some((l) => l.type === 'crossover') ? { from: 0 } : null);
    const from = over ? ((over.from % def.points.length) / def.points.length) * this.length : 0;
    const order = over ? (s: number) => (over.reverse ? this.forwardDistance(s, from) : this.forwardDistance(from, s)) : null;
    const crossed = applyElevation(this.samples, def.elevation, order, def.crossroads ?? []);
    this.bridges = crossed.bridges;
    this.crossroads = crossed.crossroads;
    this.markCrossroads();
    this.hilly = this.samples.some((s) => s.grade !== 0);
  }

  /** Where the track crosses itself, with a bridge over (see applyElevation). */
  readonly bridges: Bridge[];
  /** Where it crosses itself at the same height: a crossroads (the two roads' samples there). */
  readonly crossroads: Crossroads[];

  /**
   * Are track samples i and j on the two roads of one crossroads, close to it? Cars there can
   * hit each other although they are on different stretches of the lap.
   */
  atCrossroads(i: number | null, j: number | null): boolean {
    if (i === null || j === null || !this.crossroads.length) return false;
    const n = this.samples.length;
    const near = (p: number, q: number) => Math.min(Math.abs(p - q), n - Math.abs(p - q)) <= CROSSROADS_REACH;
    return this.crossroads.some((c) => (near(i, c.a) && near(j, c.b)) || (near(i, c.b) && near(j, c.a)));
  }

  /** The square where a crossroads' two roads overlap (a parallelogram, corners in order), for its painted box junction. */
  crossroadsBox(c: Crossroads): [number, number][] {
    const a = this.samples[c.a];
    const b = this.samples[c.b];
    const sin = Math.max(0.3, Math.abs(a.tx * b.ty - a.ty * b.tx));
    const ua = b.halfWidth / sin;
    const ub = a.halfWidth / sin;
    const p = (i: number, j: number): [number, number] => [c.x + a.tx * ua * i + b.tx * ub * j, c.y + a.ty * ua * i + b.ty * ub * j];
    return [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)];
  }

  /** Each road's edge, kerbs, run-off and walls stop where they would run onto the other road (clearR / clearL). */
  private markCrossroads(): void {
    const n = this.samples.length;
    for (const c of this.crossroads) {
      for (const [own, other] of [[c.a, c.b], [c.b, c.a]]) {
        for (let k = -CROSSROADS_REACH * 2; k <= CROSSROADS_REACH * 2; k++) {
          const s = this.samples[(((own + k) % n) + n) % n];
          for (const side of [1, -1]) {
            const wall = (side > 0 ? s.wallR : s.wallL) + 1;
            let clear = Infinity;
            for (let off = s.halfWidth - 0.6; off <= wall; off += 0.25) {
              const hit = this.queryNear(s.x + s.nx * off * side, s.y + s.ny * off * side, other, CROSSROADS_REACH * 2);
              if (hit && Math.abs(hit.d) <= hit.sample.halfWidth + 0.2) {
                clear = off;
                break;
              }
            }
            if (side > 0) s.clearR = Math.min(s.clearR, clear);
            else s.clearL = Math.min(s.clearL, clear);
          }
        }
      }
    }
  }

  /** Track has hills (otherwise slope() is always null). */
  readonly hilly: boolean;

  /** The slope where a car is (its sample index), or null on a flat track. */
  slope(index: number | null): Slope | null {
    if (!this.hilly || index === null) return null;
    const s = this.samples[index];
    return s ? { grade: s.grade, vcurv: s.vcurv, tx: s.tx, ty: s.ty } : null;
  }

  /**
   * Height of the road at a point and its rise per metre along the lap, blended between the
   * two samples either side (the 3D road is drawn the same way), so a car moving along it
   * rises smoothly instead of in 2 m steps. A hint (Car.trackIndex) keeps it on the right
   * stretch where the track crosses itself.
   */
  roadHeight(x: number, y: number, hint: number | null = null): { z: number; grade: number; tx: number; ty: number } | null {
    const hit = this.query(x, y, hint);
    if (!hit) return null;
    const a = this.samples[hit.index];
    const b = this.samples[(hit.index + 1) % this.samples.length];
    const t = clamp((hit.s - a.s) / SAMPLE_SPACING, 0, 1);
    return { z: a.z + (b.z - a.z) * t, grade: a.grade + (b.grade - a.grade) * t, tx: a.tx, ty: a.ty };
  }

  /** Forward distance along the lap from a to b (0..length). */
  forwardDistance(a: number, b: number): number {
    return (((b - a) % this.length) + this.length) % this.length;
  }

  /** Distance along the lap between two lap distances, either way round (m). */
  private lapGap(a: number, b: number): number {
    const ds = Math.abs(a - b);
    return Math.min(ds, this.length - ds);
  }

  /** Whether lap distance s lies in [from, to), allowing for the start-line wrap. */
  inRange(s: number, from: number, to: number): boolean {
    return this.forwardDistance(from, s) < this.forwardDistance(from, to);
  }

  /**
   * Shrink any wall whose far side is closer to a different part of the track, so
   * collision checks against the nearest centreline always see the right wall.
   */
  private fixWallOwnership(): void {
    const owned = (s: TrackSample, offset: number) => {
      const hit = this.query(s.x + s.nx * offset, s.y + s.ny * offset);
      if (!hit) return true;
      const ds = Math.abs(hit.s - s.s);
      return Math.min(ds, this.length - ds) < 30;
    };
    for (const s of this.samples) {
      const floor = s.halfWidth + 0.3;
      while (s.wallR > floor && !owned(s, s.wallR + 1)) s.wallR -= 0.5;
      while (s.wallL > floor && !owned(s, -(s.wallL + 1))) s.wallL -= 0.5;
    }
  }

  /** Nearest centreline segment to a point, or null if far away from the track. */
  query(x: number, y: number, hint: number | null = null, heading: number | null = null): TrackHit | null {
    // From where a car was last: stay on that stretch of track. Where the track passes close
    // to itself (or crosses, like Suzuka), the nearest centreline can belong to another part.
    if (hint !== null) {
      const near = this.queryNear(x, y, hint, HINT_SAMPLES);
      const n = this.samples.length;
      const moved = Math.abs(((near?.index ?? hint) - hint + n + n / 2) % n - n / 2);
      if (near && moved < HINT_SAMPLES - 1 && Math.abs(near.d) < Math.max(near.sample.wallR, near.sample.wallL) + 5) return near;
    }
    const list = this.grid.get(cellKey(Math.floor(x / GRID_CELL), Math.floor(y / GRID_CELL)));
    if (!list) return null;
    return this.nearest(x, y, list, heading);
  }

  /**
   * The sample index nearest a point, starting from a hint (see query). Without a hint, a
   * heading picks the stretch of track pointing the same way where two are about as near
   * (on Suzuka's crossover, say).
   */
  locate(x: number, y: number, hint: number | null = null, heading: number | null = null): number | null {
    return this.query(x, y, hint, heading)?.index ?? null;
  }

  /** Nearest point on the stretch of centreline within `radius` samples of `index`. */
  private queryNear(x: number, y: number, index: number, radius: number): TrackHit | null {
    const n = this.samples.length;
    const list: number[] = [];
    for (let k = -radius; k <= radius; k++) list.push((((index + k) % n) + n) % n);
    return this.nearest(x, y, list);
  }

  private nearest(x: number, y: number, list: readonly number[], heading: number | null = null): TrackHit | null {
    const n = this.samples.length;
    const project = (i: number) => {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % n];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const t = clamp(((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey), 0, 1);
      return { t, dist: Math.hypot(x - (a.x + ex * t), y - (a.y + ey * t)), ex, ey };
    };
    let best = -1;
    let bestDist = Infinity;
    let bestT = 0;
    for (const i of list) {
      const p = project(i);
      if (p.dist < bestDist) {
        bestDist = p.dist;
        best = i;
        bestT = p.t;
      }
    }
    if (best < 0) return null;
    // Where two stretches of track are about as near (Suzuka's crossover), a heading picks the
    // one the car is driving along.
    if (heading !== null) {
      const hx = Math.cos(heading);
      const hy = Math.sin(heading);
      let bestAlign = -Infinity;
      for (const i of list) {
        const p = project(i);
        if (p.dist > bestDist + HEADING_TIE) continue;
        const align = (hx * p.ex + hy * p.ey) / (Math.hypot(p.ex, p.ey) || 1);
        if (align > bestAlign + 1e-6) {
          bestAlign = align;
          best = i;
          bestT = p.t;
        }
      }
    }
    const a = this.samples[best];
    const b = this.samples[(best + 1) % n];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey);
    const nx = -ey / len;
    const ny = ex / len;
    const px = a.x + ex * bestT;
    const py = a.y + ey * bestT;
    return {
      index: best,
      d: (x - px) * nx + (y - py) * ny,
      s: a.s + bestT * SAMPLE_SPACING,
      sample: bestT < 0.5 ? a : b,
      nx,
      ny,
    };
  }

  surfaceAt(x: number, y: number, hint: number | null = null): Surface {
    const hit = this.query(x, y, hint);
    if (!hit) return SURFACES.wall;
    const { d, sample } = hit;
    const right = d >= 0;
    const off = Math.abs(d);
    if (off <= sample.halfWidth) return SURFACES.asphalt;
    if (this.onPitSide(sample, d) && off <= sample.halfWidth + sample.pitWidth) return SURFACES.pit;
    if (off <= sample.halfWidth + KERB_WIDTH && (right ? sample.kerbR : sample.kerbL)) return SURFACES.kerb;
    if (off <= (right ? sample.wallR : sample.wallL)) return SURFACES[right ? sample.surfR : sample.surfL];
    return SURFACES.wall;
  }

  /**
   * Wall penetration at a point (e.g. a car corner). The car's centre decides which side
   * of the pit wall it is on, since the pit wall can be hit from both sides.
   */
  wallContact(x: number, y: number, carX = x, carY = y, hint: number | null = null): WallContact | null {
    let hit = this.query(x, y, hint);
    // A car only meets the walls of the stretch of track it is on. Where two parts of the
    // track run close together, a corner of the car can be nearer the other one; measured
    // against that, the car would be pushed through to it.
    const home = hint !== null ? null : carX === x && carY === y ? hit : this.query(carX, carY);
    if (hit && home && this.lapGap(hit.s, home.s) > OTHER_SECTION) {
      hit = this.queryNear(x, y, home.index, OWN_SECTION_SAMPLES);
    }
    if (!hit) return null;
    const { d, sample, nx, ny } = hit;
    if (d > sample.wallR) return { nx: -nx, ny: -ny, depth: d - sample.wallR };
    if (-d > sample.wallL) return { nx, ny, depth: -d - sample.wallL };
    if (this.pit && sample.pitWall) {
      const side = this.pit.side;
      const wall = sample.halfWidth + PIT_WALL_OFFSET;
      const here = d * side;
      const car = ((carX - x) * nx + (carY - y) * ny + d) * side;
      if (car < wall && here > wall) return { nx: -nx * side, ny: -ny * side, depth: here - wall };
      if (car >= wall && here < wall) return { nx: nx * side, ny: ny * side, depth: wall - here };
    }
    return null;
  }

  /** Is lateral offset d on the pit lane side of a sample with pit lane surface (lane or taper)? */
  onPitSide(sample: TrackSample, d: number): boolean {
    return sample.pitWidth > 0 && this.pit !== null && d * this.pit.side > 0;
  }

  private buildGrid(): void {
    const n = this.samples.length;
    let reach = 0;
    for (const s of this.samples) reach = Math.max(reach, s.wallR, s.wallL);
    reach += 10;
    for (let i = 0; i < n; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % n];
      const x0 = Math.floor((Math.min(a.x, b.x) - reach) / GRID_CELL);
      const x1 = Math.floor((Math.max(a.x, b.x) + reach) / GRID_CELL);
      const y0 = Math.floor((Math.min(a.y, b.y) - reach) / GRID_CELL);
      const y1 = Math.floor((Math.max(a.y, b.y) + reach) / GRID_CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const key = cellKey(cx, cy);
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(i);
        }
      }
    }
  }
}

/**
 * Pit lane alongside the start/finish straight, like at real circuits. Uses the side from
 * the track file when given (if there is room), otherwise whichever side has more room.
 */
function buildPitLane(samples: TrackSample[], length: number, def: PitDef | undefined): PitLane | null {
  const n = samples.length;
  const at = (i: number) => samples[((i % n) + n) % n];
  // Pit lanes follow the start/finish straight and any gentle bends either side of it.
  const straight = (i: number) => Math.abs(at(i).curvature) < 1 / 100;
  let back = 0;
  while (back < n / 3 && straight(-back - 1)) back++;
  let fwd = 0;
  while (fwd < n / 3 && straight(fwd + 1)) fwd++;
  const explicit = def?.from !== undefined && def?.to !== undefined;
  const first = explicit ? Math.round(def!.from! / SAMPLE_SPACING) : -back + 5;
  const last = explicit ? Math.round(def!.to! / SAMPLE_SPACING) : fwd - 10;
  if ((last - first) * SAMPLE_SPACING < 2 * PIT_OPENING + 80) return null;

  const range: TrackSample[] = [];
  for (let i = first; i <= last; i++) range.push(at(i));
  const need = (s: TrackSample) => s.halfWidth + PIT_LANE_INNER + PIT_LANE_WIDTH + 1;
  // On the inside of a bend the lane must also stay clear of the bend's centre.
  const limit = (s: TrackSample, side: 1 | -1) => {
    const wall = side > 0 ? s.maxWallR : s.maxWallL;
    return s.curvature * side > 0 ? Math.min(wall, 0.8 / Math.abs(s.curvature)) : wall;
  };
  const room = (side: 1 | -1) => Math.min(...range.map((s) => limit(s, side) - need(s)));
  const preferred: 1 | -1 = def?.side === 'left' ? -1 : 1;
  const order: (1 | -1)[] = def ? [preferred, -preferred as 1 | -1] : room(1) >= room(-1) ? [1, -1] : [-1, 1];
  const side = order.find((sd) => room(sd) >= 0);
  if (!side) return null;

  const wrap = (v: number) => ((v % length) + length) % length;
  const laneLength = range.length * SAMPLE_SPACING;
  const full = PIT_LANE_INNER + PIT_LANE_WIDTH;
  range.forEach((s, k) => {
    s.pit = true;
    s.pitWidth = full;
    const along = k * SAMPLE_SPACING;
    s.pitWall = along >= PIT_OPENING && along <= laneLength - PIT_OPENING;
    if (side > 0) {
      s.wallR = Math.max(s.wallR, need(s));
      s.kerbR = false;
    } else {
      s.wallL = Math.max(s.wallL, need(s));
      s.kerbL = false;
    }
  });

  // Taper the lane surface into the track at both ends, so cars can merge without leaving it.
  const taperSamples = Math.round(PIT_TAPER / SAMPLE_SPACING);
  for (let k = 1; k <= taperSamples; k++) {
    const width = full * (1 - k / (taperSamples + 1));
    for (const s of [at(first - k), at(last + k)]) {
      if (s.pit) continue;
      s.pitWidth = Math.max(s.pitWidth, width);
      if (side > 0) {
        s.wallR = Math.max(s.wallR, s.halfWidth + width + 1);
        s.kerbR = false;
      } else {
        s.wallL = Math.max(s.wallL, s.halfWidth + width + 1);
        s.kerbL = false;
      }
    }
  }

  const entry = wrap(first * SAMPLE_SPACING);
  const exit = wrap(last * SAMPLE_SPACING);
  const wallStart = wrap(entry + PIT_OPENING);
  const wallEnd = wrap(exit - PIT_OPENING);
  // One box per possible car, from far enough in to stop from the pit limit, to just short of
  // the lane's end: spaced out so a car can pull into its box past one parked in the box before.
  const spacing = Math.min(14, (laneLength - PIT_OPENING - 15 - 10) / 10);
  const boxes = Array.from({ length: 10 }, (_, i) => wrap(wallStart + 15 + i * spacing));
  return { side, entry, exit, wallStart, wallEnd, boxes };
}

/** DRS zones on the two longest straights: open just after the straight starts, close before braking. */
function findDrsZones(samples: TrackSample[], length: number): DrsZone[] {
  const n = samples.length;
  const straight = samples.map((s) => Math.abs(s.curvature) < 1 / 500);
  const first = straight.indexOf(false);
  if (first < 0) return [];
  const runs: { start: number; len: number }[] = [];
  let runStart = -1;
  for (let k = 1; k <= n; k++) {
    const i = (first + k) % n;
    if (straight[i] && runStart < 0) runStart = i;
    if (!straight[i] && runStart >= 0) {
      runs.push({ start: runStart, len: (((i - runStart) % n) + n) % n });
      runStart = -1;
    }
  }
  const wrap = (v: number) => ((v % length) + length) % length;
  return runs
    .map((r) => ({ start: samples[r.start].s, len: r.len * SAMPLE_SPACING }))
    .filter((r) => r.len >= 200)
    .sort((a, b) => b.len - a.len)
    .slice(0, 2)
    .map((r) => ({ detect: wrap(r.start - 80), start: wrap(r.start + 20), end: wrap(r.start + r.len - 40) }))
    .sort((a, b) => a.start - b.start);
}

function cellKey(cx: number, cy: number): number {
  return cx * 100003 + cy;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

type Pt = [number, number];

/** Closed centripetal Catmull-Rom spline through the control points. */
function splineClosed(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const steps = Math.max(8, Math.ceil(dist(p1, p2)));
    const t1 = Math.sqrt(dist(p0, p1)) || 1e-4;
    const t2 = t1 + (Math.sqrt(dist(p1, p2)) || 1e-4);
    const t3 = t2 + (Math.sqrt(dist(p2, p3)) || 1e-4);
    for (let j = 0; j < steps; j++) {
      const t = t1 + ((t2 - t1) * j) / steps;
      const a1 = mix(p0, p1, t / t1);
      const a2 = mix(p1, p2, (t - t1) / (t2 - t1));
      const a3 = mix(p2, p3, (t - t2) / (t3 - t2));
      const b1 = mix(a1, a2, t / t2);
      const b2 = mix(a2, a3, (t - t1) / (t3 - t1));
      out.push(mix(b1, b2, (t - t1) / (t2 - t1)));
    }
  }
  return out;
}

/** Resample a closed polyline to (almost) evenly spaced points. */
function resampleClosed(poly: Pt[], spacing: number): Pt[] {
  const n = poly.length;
  let total = 0;
  for (let i = 0; i < n; i++) total += dist(poly[i], poly[(i + 1) % n]);
  const count = Math.round(total / spacing);
  const step = total / count;
  const out: Pt[] = [];
  let seg = 0;
  let segStart = 0;
  let segLen = dist(poly[0], poly[1 % n]);
  for (let k = 0; k < count; k++) {
    const target = k * step;
    while (segStart + segLen < target && seg < n - 1) {
      segStart += segLen;
      seg++;
      segLen = dist(poly[seg], poly[(seg + 1) % n]);
    }
    out.push(mix(poly[seg], poly[(seg + 1) % n], segLen > 0 ? (target - segStart) / segLen : 0));
  }
  return out;
}

function buildSamples(pts: Pt[], halfWidth: number): TrackSample[] {
  const n = pts.length;
  const at = (i: number) => pts[((i % n) + n) % n];

  // Raw signed curvature from the turn angle between neighbouring segments.
  const rawK = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const [ax, ay] = sub(at(i), at(i - 1));
    const [bx, by] = sub(at(i + 1), at(i));
    rawK[i] = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / SAMPLE_SPACING;
  }
  const k = smoothClosed(rawK, 10);
  const kAbsMax = windowMaxAbs(rawK, 15);

  // Run-off: wide on the outside of corners, narrow on the inside.
  const runR = new Array<number>(n);
  const runL = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const extra = clamp((Math.abs(k[i]) - 1 / 400) * 3000, 0, 22);
    const right = k[i] > 0;
    runR[i] = right ? 7 : 12 + extra;
    runL[i] = right ? 12 + extra : 7;
  }
  const runRs = smoothClosed(runR, 20);
  const runLs = smoothClosed(runL, 20);

  const samples: TrackSample[] = [];
  for (let i = 0; i < n; i++) {
    const [dx, dy] = sub(at(i + 1), at(i - 1));
    const len = Math.hypot(dx, dy);
    const tx = dx / len;
    const ty = dy / len;
    const cornering = Math.abs(k[i]) > 1 / 300;
    // Keep the inside wall clear of the corner's centre of curvature.
    const maxInside = Math.max(1.5, 0.8 / Math.max(kAbsMax[i], 1e-6) - halfWidth - KERB_WIDTH);
    const turningRight = k[i] > 0;
    const runoffR = turningRight ? Math.min(runRs[i], maxInside) : runRs[i];
    const runoffL = turningRight ? runLs[i] : Math.min(runLs[i], maxInside);
    samples.push({
      x: at(i)[0],
      y: at(i)[1],
      tx,
      ty,
      nx: -ty,
      ny: tx,
      s: i * SAMPLE_SPACING,
      halfWidth,
      curvature: k[i],
      kerbR: cornering,
      kerbL: cornering,
      wallR: halfWidth + KERB_WIDTH + runoffR,
      wallL: halfWidth + KERB_WIDTH + runoffL,
      surfR: cornering && !turningRight ? 'gravel' : 'grass',
      surfL: cornering && turningRight ? 'gravel' : 'grass',
      maxWallR: Infinity,
      maxWallL: Infinity,
      pit: false,
      pitWidth: 0,
      pitWall: false,
      ground: 0,
      z: 0,
      grade: 0,
      vcurv: 0,
      deck: false,
      clearR: Infinity,
      clearL: Infinity,
    });
  }
  limitWallsByClearance(samples);
  return samples;
}

/** How high a bridge's deck is over the road underneath (m), and its ramps: flat this far either side, down to the ground by RAMP_END. */
export const BRIDGE_HEIGHT = 7.5;
const RAMP_FLAT = 40;
const RAMP_END = 230;
/** Two stretches crossing must be this many samples apart along the lap. */
const CROSS_APART = 60;

/** Where the track crosses itself: the samples on the road underneath and on the bridge over it. */
export interface Bridge {
  lower: number;
  upper: number;
}

/** A crossroads: the samples of the two roads where they cross at the same height (b drawn on top). */
export interface Crossroads {
  a: number;
  b: number;
  x: number;
  y: number;
}

/** Samples either side of a crossroads where its two roads count as one place (cars meet, walls give way). */
const CROSSROADS_REACH = 30;
/** A crossroads is flat this far either side (m), then eases back to the land over CROSSROADS_EASE. */
const CROSSROADS_FLAT = 24;
const CROSSROADS_EASE = 140;
/** The road drawn on top at a crossroads sits this much higher, so the two never flicker in 3D. */
const CROSSROADS_LIFT = 0.04;

/**
 * Where the centreline crosses itself, each crossing once, as the nearest pair of samples
 * (`order` says which stretch came first: that one stays underneath).
 */
function findCrossings(samples: TrackSample[], order: (s: number) => number): Bridge[] {
  const n = samples.length;
  const out: Bridge[] = [];
  const dist = (i: number, j: number) => {
    const a = samples[((i % n) + n) % n];
    const b = samples[((j % n) + n) % n];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const o = (p: TrackSample, q: TrackSample, r: TrackSample) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (let i = 0; i < n; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % n];
    for (let j = i + CROSS_APART; j < n; j++) {
      if (n - (j - i) < CROSS_APART) continue;
      const c = samples[j];
      const d = samples[(j + 1) % n];
      if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x)) continue;
      if (Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y)) continue;
      if (o(a, b, c) * o(a, b, d) >= 0 || o(c, d, a) * o(c, d, b) >= 0) continue;
      // The nearest pair of samples there.
      let best = { i, j, d: dist(i, j) };
      for (let p = -3; p <= 4; p++) for (let q = -3; q <= 4; q++) if (dist(i + p, j + q) < best.d) best = { i: i + p, j: j + q, d: dist(i + p, j + q) };
      const bi = ((best.i % n) + n) % n;
      const bj = ((best.j % n) + n) % n;
      const near = (x: number, y: number) => Math.min(Math.abs(x - y), n - Math.abs(x - y)) < 10;
      if (out.some((x) => (near(x.lower, bi) && near(x.upper, bj)) || (near(x.lower, bj) && near(x.upper, bi)))) continue;
      const first = order(samples[bi].s) <= order(samples[bj].s);
      out.push(first ? { lower: bi, upper: bj } : { lower: bj, upper: bi });
    }
  }
  return out;
}

/**
 * Heights along the lap: the real terrain (interpolated from the track file), plus a bridge
 * wherever the track crosses itself: the stretch that comes later in `order` goes over (Suzuka:
 * later in the lap; a drawn track: drawn later). Where several cross at one spot they stack,
 * each a deck higher. Then the slope and its change at every sample, which the car physics uses.
 */
function applyElevation(samples: TrackSample[], elevation: ElevationDef | undefined, order: ((s: number) => number) | null, level: [number, number][]): { bridges: Bridge[]; crossroads: Crossroads[] } {
  const n = samples.length;
  if (elevation) {
    // A cubic B-spline through the heights: smooth slope and smooth change of slope, so a
    // car's weight and pitch change gradually (straight lines between the points made both
    // jump every `step` metres, which shook the car).
    const h = elevation.heights;
    const m = h.length;
    const p = (i: number) => h[((i % m) + m) % m];
    for (const s of samples) {
      const f = s.s / elevation.step;
      const i = Math.floor(f);
      const t = f - i;
      const t2 = t * t;
      const t3 = t2 * t;
      s.ground = s.z =
        ((1 - t) ** 3 * p(i - 1) + (3 * t3 - 6 * t2 + 4) * p(i) + (-3 * t3 + 3 * t2 + 3 * t + 1) * p(i + 1) + t3 * p(i + 2)) / 6;
    }
  }
  const all = order || level.length ? findCrossings(samples, order ?? ((s) => s)) : [];
  // Crossings marked as crossroads (within 30 m of one of the points) stay at ground level.
  const isLevel = (b: Bridge) => level.some(([x, y]) => Math.hypot(samples[b.lower].x - x, samples[b.lower].y - y) < 30);
  const crossroads: Crossroads[] = all.filter(isLevel).map((b) => ({ a: b.lower, b: b.upper, x: samples[b.lower].x, y: samples[b.lower].y }));
  const bridges = order ? all.filter((b) => !isLevel(b)) : [];
  flattenCrossroads(samples, crossroads);
  if (bridges.length && order) {
    const at = (i: number) => samples[((i % n) + n) % n];
    // Each bridge's deck height, raised until it clears whatever is underneath (which may be a
    // bridge itself); the earliest-drawn first, so a stack settles in a few rounds.
    bridges.sort((a, b) => order(samples[a.upper].s) - order(samples[b.upper].s));
    const decks = new Map<number, number>();
    const ramps = (upper: number, deck: number, f: (s: TrackSample, smooth: number) => void) => {
      const rise = deck - samples[upper].ground;
      // Higher decks get longer ramps, so the climb stays about as steep.
      const end = RAMP_FLAT + (RAMP_END - RAMP_FLAT) * Math.max(1, rise / 9);
      const reach = Math.ceil(end / SAMPLE_SPACING);
      for (let k = -reach; k <= reach; k++) {
        const d = Math.abs(k) * SAMPLE_SPACING;
        const t = d <= RAMP_FLAT ? 1 : Math.max(0, (end - d) / (end - RAMP_FLAT));
        f(at(upper + k), t * t * (3 - 2 * t));
      }
    };
    for (let round = 0; round < 12; round++) {
      for (const s of samples) s.z = s.ground;
      for (const [upper, deck] of decks) ramps(upper, deck, (s, smooth) => (s.z = Math.max(s.z, s.ground + (deck - s.ground) * smooth)));
      let changed = false;
      for (const b of bridges) {
        // Over the road underneath as it stands, whatever the upper one's ground does.
        const need = samples[b.lower].z + BRIDGE_HEIGHT;
        if ((decks.get(b.upper) ?? -Infinity) < need - 0.01) {
          decks.set(b.upper, need);
          changed = true;
        }
      }
      if (!changed) break;
    }
    for (const b of bridges) {
      const lower = samples[b.lower];
      const lowerReach = Math.max(lower.wallL, lower.wallR) + 6;
      ramps(b.upper, decks.get(b.upper)!, (s) => {
        const across = Math.abs((s.x - lower.x) * lower.nx + (s.y - lower.y) * lower.ny);
        const along = Math.abs((s.x - lower.x) * lower.tx + (s.y - lower.y) * lower.ty);
        if (across < lowerReach + Math.max(s.wallL, s.wallR) && along < 40) s.deck = true;
      });
    }
  }
  if (!bridges.length) for (const s of samples) s.z = s.ground;
  const z = (i: number) => samples[((i % n) + n) % n].z;
  if (!samples.some((s) => s.z !== 0)) return { bridges, crossroads };
  // The road's vertical curve over ~80 m: real dips and crests, not the small bumps of the
  // terrain data (at 300 km/h those made the car's grip pulse up and down).
  const raw = samples.map((_, i) => (z(i + 15) - 2 * z(i) + z(i - 15)) / (15 * SAMPLE_SPACING) ** 2);
  const vcurv = smoothClosed(smoothClosed(raw, 10), 10);
  samples.forEach((s, i) => {
    s.grade = (z(i + 3) - z(i - 3)) / (6 * SAMPLE_SPACING);
    s.vcurv = vcurv[i];
  });
  return { bridges, crossroads };
}

/**
 * Both roads of a crossroads meet at one height: each is laid flat over the crossing (at the
 * average of the two) and eased back into the land either side. The one drawn on top (b) sits
 * a few centimetres higher, so the two road surfaces never fight in 3D.
 */
function flattenCrossroads(samples: TrackSample[], crossroads: Crossroads[]): void {
  const n = samples.length;
  for (const c of crossroads) {
    const target = (samples[c.a].ground + samples[c.b].ground) / 2;
    const apart = Math.min(Math.abs(c.a - c.b), n - Math.abs(c.a - c.b)) * SAMPLE_SPACING;
    const ease = Math.max(20, Math.min(CROSSROADS_EASE, apart / 2 - CROSSROADS_FLAT));
    for (const [i, lift] of [[c.a, 0], [c.b, CROSSROADS_LIFT]]) {
      const reach = Math.ceil((CROSSROADS_FLAT + ease) / SAMPLE_SPACING);
      for (let k = -reach; k <= reach; k++) {
        const d = Math.abs(k) * SAMPLE_SPACING;
        const t = d <= CROSSROADS_FLAT ? 1 : Math.max(0, 1 - (d - CROSSROADS_FLAT) / ease);
        const w = t * t * (3 - 2 * t);
        const s = samples[(((i + k) % n) + n) % n];
        s.ground = s.ground * (1 - w) + (target + lift) * w;
      }
    }
  }
}

/**
 * Where two parts of the track run close together, pull both walls back to just short
 * of the halfway line between them. Otherwise one section's run-off overlaps the other
 * and cars slip through the walls.
 */
function limitWallsByClearance(samples: TrackSample[]): void {
  const n = samples.length;
  const total = n * SAMPLE_SPACING;
  let reach = 0;
  for (const s of samples) reach = Math.max(reach, s.wallR, s.wallL);
  const searchR = reach * 2 + SAMPLE_SPACING;
  const clearR = new Array<number>(n).fill(Infinity);
  const clearL = new Array<number>(n).fill(Infinity);

  for (let i = 0; i < n; i++) {
    const a = samples[i];
    for (let j = 0; j < n; j++) {
      const b = samples[j];
      const c = samples[(j + 1) % n];
      if (Math.abs(b.x - a.x) > searchR || Math.abs(b.y - a.y) > searchR) continue;
      const t = rayHitsSegment(a.x, a.y, a.nx, a.ny, b, c);
      if (t === null) continue;
      // Ignore the bit of track we're on: a genuinely different section is much
      // further away along the lap than it is in a straight line.
      let ds = Math.abs(b.s - a.s);
      ds = Math.min(ds, total - ds);
      if (ds < 1.3 * Math.abs(t) + 4) continue;
      if (t > 0) clearR[i] = Math.min(clearR[i], t);
      else clearL[i] = Math.min(clearL[i], -t);
    }
  }

  const minR = windowMin(clearR, 3);
  const minL = windowMin(clearL, 3);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const floor = s.halfWidth + 0.3;
    s.maxWallR = minR[i] / 2 - 1;
    s.maxWallL = minL[i] / 2 - 1;
    s.wallR = Math.max(floor, Math.min(s.wallR, minR[i] / 2 - 1));
    s.wallL = Math.max(floor, Math.min(s.wallL, minL[i] / 2 - 1));
  }
}

/** Signed distance along the line (ox, oy) + t * (dx, dy) to segment b-c, or null if it misses. */
function rayHitsSegment(ox: number, oy: number, dx: number, dy: number, b: TrackSample, c: TrackSample): number | null {
  const ex = c.x - b.x;
  const ey = c.y - b.y;
  const denom = dx * ey - dy * ex;
  if (Math.abs(denom) < 1e-9) return null;
  const wx = b.x - ox;
  const wy = b.y - oy;
  const t = (wx * ey - wy * ex) / denom;
  const u = (wx * dy - wy * dx) / denom;
  return u >= 0 && u <= 1 ? t : null;
}

function windowMin(values: number[], radius: number): number[] {
  const n = values.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let m = Infinity;
    for (let j = -radius; j <= radius; j++) m = Math.min(m, values[(((i + j) % n) + n) % n]);
    out[i] = m;
  }
  return out;
}

function smoothClosed(values: number[], radius: number): number[] {
  const n = values.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = -radius; j <= radius; j++) sum += values[(((i + j) % n) + n) % n];
    out[i] = sum / (2 * radius + 1);
  }
  return out;
}

function windowMaxAbs(values: number[], radius: number): number[] {
  const n = values.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = -radius; j <= radius; j++) m = Math.max(m, Math.abs(values[(((i + j) % n) + n) % n]));
    out[i] = m;
  }
  return out;
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function sub(a: Pt, b: Pt): Pt {
  return [a[0] - b[0], a[1] - b[1]];
}

function mix(a: Pt, b: Pt, t: number): Pt {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
