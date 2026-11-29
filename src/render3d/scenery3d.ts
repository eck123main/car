import * as THREE from 'three';
import type { Track, TrackSample } from '../track/track';
import { at, QuadBuilder } from './trackMesh';
import { Trackside3d } from './trackside3d';
import { pickKind, treeMeshes, type TreeKind, type TreeSpot } from './trees3d';
import type { TreeMap } from '../track/treeMap';
import type { Flora, SceneryDef } from '../track/types';

/**
 * Static 3D scenery, built once per track: trees (instanced, so thousands of them are a
 * couple of draw calls), grandstands with a crowd, pit garages, the start
 * gantry and hills on the horizon. Everything stays clear of the walls of every part of the
 * track. Nothing moves.
 */

const TREE_STEP = 8;
const TREE_REACH = 220;
const STAND_GAP = 5;
const STAND_ROWS = 10;
const STADIUM_ROWS = 22;
const ROW_DEPTH = 1.1;
const ROW_RISE = 0.55;
const MAX_CORNER_STANDS = 4;
const CORNER_STAND_SPACING = 400;
const SEATS = ['#2f5fa8', '#a83232', '#6d6f73', '#2f8a5a', '#c48a1c'];
const CROWD = ['#e8e8e8', '#d22b2b', '#ff8a00', '#1f5fd1', '#f2d22e', '#1b1b1b', '#27a35a', '#c48a6a'];

function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface SceneryOptions {
  /** Trees per spot compared with normal. */
  trees: number;
  /** Places kept clear for landmarks (water, buildings). */
  blocked: (x: number, y: number, margin: number) => boolean;
  /** Colour of the hills on the horizon, and whether they're mountains (the Alps). */
  hills: string;
  alps?: boolean;
  /** The real skyline round the circuit (`SceneryDef.horizon`). */
  horizon?: number[];
  /** Height of the road near a point (boards on a bridge ramp stand up with it). */
  heightAt?: (x: number, y: number) => number;
  /** Height of the land (trees stand on it), and its average (the horizon hills). */
  groundAt?: (x: number, y: number) => number;
  base?: number;
  /** Night race: lit hoardings, windows and screens. */
  night?: boolean;
  /** Where the real woods, parks and trees are (OpenStreetMap), if the track has a map. */
  treeMap?: TreeMap | null;
}

/** The region's trees: the track's `flora`, or a guess from its land. */
export function floraOf(def: SceneryDef | null | undefined): Flora {
  if (def?.flora) return def.flora;
  if (def?.land === 'desert') return 'desert';
  if (def?.land === 'dunes') return 'semiarid';
  return 'temperate';
}

/** Most trees planted from a tree map (instanced, but each is still ~30 triangles). */
const MAP_TREES = 5500;
/** Within this far past the wall, mapped woods are planted thickly; further out, thinned to the budget. */
const NEAR_WOOD = 140;

const LAMP_ON = '#ff1a1a';
const LAMP_OFF = '#2a0808';

export class Scenery3d {
  readonly group = new THREE.Group();
  private readonly rnd: () => number;
  private readonly ss: TrackSample[];
  private readonly solid = new QuadBuilder();
  /** One material per column of start lights, so they light up one by one. */
  private readonly lamps: THREE.MeshBasicMaterial[] = [];
  private lit = -1;
  /** Samples with a grandstand behind the wall (they get a catch fence). */
  private readonly standSamples: { i: number; side: 1 | -1 }[] = [];
  private trackside: Trackside3d | null = null;
  private readonly treeDisposables: { dispose(): void }[] = [];

  constructor(
    private readonly track: Track,
    material: THREE.Material,
    private readonly opts: SceneryOptions = { trees: 1, blocked: () => false, hills: '#5d7a8a' },
  ) {
    this.rnd = rng(hash(track.name));
    this.ss = track.samples;
    this.addGarages();
    this.addStadiums();
    this.addMainStands();
    this.addCornerStands();
    this.addGantry();
    this.trackside = new Trackside3d({
      track,
      solid: this.solid,
      rnd: this.rnd,
      night: !!opts.night,
      clear: (x, y, margin) => this.clear(x, y, margin),
      groundAt: (x, y) => opts.groundAt?.(x, y) ?? 0,
      stands: this.standSamples,
    });
    this.group.add(this.trackside.group);
    if (!this.solid.empty) this.group.add(new THREE.Mesh(this.solid.build(), material));
    this.addTrees();
    this.addHills();
  }

  /** At least `margin` metres beyond the walls of whichever part of the track is nearest. */
  private clear(x: number, y: number, margin: number): boolean {
    if (this.opts.blocked(x, y, margin) || this.trackside?.blocked(x, y, margin)) return false;
    const hit = this.track.query(x, y);
    if (!hit) return true;
    const wall = hit.d >= 0 ? hit.sample.wallR : hit.sample.wallL;
    return Math.abs(hit.d) - wall > margin;
  }

  /** Stadium sections (Mexico's Foro Sol): tall stands on both sides. */
  private addStadiums(): void {
    const n = this.ss.length;
    for (const l of this.track.scenery?.landmarks ?? []) {
      if (l.type !== 'stadium') continue;
      const i0 = Math.floor((l.from ?? 0) * n);
      const len = (((Math.floor((l.to ?? 0) * n) - i0) % n) + n) % n;
      for (const side of [1, -1] as const) this.stand(i0, i0 + len, side, STADIUM_ROWS);
    }
  }

  private sample(i: number): TrackSample {
    const n = this.ss.length;
    return this.ss[((i % n) + n) % n];
  }

  private wall(s: TrackSample, side: 1 | -1): number {
    return side === 1 ? s.wallR : s.wallL;
  }

  /** A stepped grandstand along samples [i0, i1] on one side, cut short where it isn't clear. */
  private stand(i0: number, i1: number, side: 1 | -1, rows = STAND_ROWS): boolean {
    const depth = rows * ROW_DEPTH;
    const ok = (s: TrackSample) => {
      const base = this.wall(s, side) + STAND_GAP;
      const p = at(s, side * base);
      const q = at(s, side * (base + depth + 2));
      return this.clear(p[0], p[2], STAND_GAP - 1) && this.clear(q[0], q[2], STAND_GAP - 1);
    };
    const seat = SEATS[Math.floor(this.rnd() * SEATS.length)];
    let built = 0;
    for (let i = i0; i < i1; i++) {
      const a = this.sample(i);
      const b = this.sample(i + 1);
      if (!ok(a) || !ok(b)) continue;
      built++;
      this.standSamples.push({ i: ((i % this.ss.length) + this.ss.length) % this.ss.length, side });
      const ba = this.wall(a, side) + STAND_GAP;
      const bb = this.wall(b, side) + STAND_GAP;
      const q = this.solid;
      for (let r = 0; r < rows; r++) {
        const h0 = 0.8 + r * ROW_RISE;
        const h1 = h0 + ROW_RISE;
        const da0 = side * (ba + r * ROW_DEPTH);
        const da1 = side * (ba + (r + 1) * ROW_DEPTH);
        const db0 = side * (bb + r * ROW_DEPTH);
        const db1 = side * (bb + (r + 1) * ROW_DEPTH);
        // Riser, then the row: mostly crowd, some empty seats.
        q.quad(at(a, da0, h0), at(b, db0, h0), at(b, db0, h1), at(a, da0, h1), seat);
        const full = this.rnd() < 0.8;
        q.quad(at(a, da0, h1), at(b, db0, h1), at(b, db1, h1), at(a, da1, h1), full ? CROWD[Math.floor(this.rnd() * CROWD.length)] : seat);
        if (full) {
          // Heads: a little block on the row.
          const m = 0.25 + this.rnd() * 0.5;
          const lerp = (s: TrackSample, off: number, h: number): [number, number, number] => at(s, off, h);
          const c = CROWD[Math.floor(this.rnd() * CROWD.length)];
          const pa = side * (ba + (r + 0.3) * ROW_DEPTH);
          const pb = side * (bb + (r + 0.3) * ROW_DEPTH);
          q.quad(lerp(a, pa, h1), lerp(b, pb, h1), lerp(b, pb, h1 + m), lerp(a, pa, h1 + m), c);
        }
      }
      // Front wall, back wall and roof.
      const top = 0.8 + rows * ROW_RISE;
      q.quad(at(a, side * ba, 0), at(b, side * bb, 0), at(b, side * bb, 0.8), at(a, side * ba, 0.8), '#4f555c');
      q.quad(at(a, side * (ba + depth), 0), at(b, side * (bb + depth), 0), at(b, side * (bb + depth), top + 3), at(a, side * (ba + depth), top + 3), '#4f555c');
      q.quad(at(a, side * (ba - 1), top + 3.2), at(b, side * (bb - 1), top + 3.2), at(b, side * (bb + depth), top + 3), at(a, side * (ba + depth), top + 3), '#c9ced3');
    }
    return built > 5;
  }

  /** Grandstands along the main straight, opposite the pits. */
  private addMainStands(): void {
    const side = (this.track.pit ? -this.track.pit.side : 1) as 1 | -1;
    this.stand(-110, 50, side);
  }

  /** Grandstands round the outside of the big braking zones. */
  private addCornerStands(): void {
    const ss = this.ss;
    const n = ss.length;
    const tight = (i: number) => Math.abs(this.sample(i).curvature) >= 1 / 80;
    const fast = (i: number) => Math.abs(this.sample(i).curvature) < 1 / 150;
    const placed: number[] = [0];
    for (let i = 0; i < n && placed.length <= MAX_CORNER_STANDS; i++) {
      if (!tight(i) || tight(i - 1)) continue;
      let approach = true;
      for (let j = 8; j <= 30; j++) if (!fast(i - j)) approach = false;
      if (!approach) continue;
      if (placed.some((p) => this.track.forwardDistance(p * 2, i * 2) < CORNER_STAND_SPACING && this.track.forwardDistance(i * 2, p * 2) < CORNER_STAND_SPACING)) continue;
      // Outside of the corner: a right-hander (positive curvature) has its outside on the left.
      const side = (ss[(i + 5) % n].curvature > 0 ? -1 : 1) as 1 | -1;
      if (this.stand(i - 30, i + 15, side)) placed.push(i);
    }
  }

  /** Pit garages behind the pit lane. */
  private addGarages(): void {
    const pit = this.track.pit;
    if (!pit) return;
    const side = pit.side;
    const n = this.ss.length;
    const start = Math.floor(pit.wallStart / 2);
    const len = Math.floor(this.track.forwardDistance(pit.wallStart, pit.wallEnd) / 2);
    const q = this.solid;
    const depth = 14;
    const height = 7;
    for (let k = 0; k < len; k++) {
      const a = this.ss[(start + k) % n];
      const b = this.ss[(start + k + 1) % n];
      const ba = this.wall(a, side) + 1.5;
      const bb = this.wall(b, side) + 1.5;
      const pa = at(a, side * (ba + depth));
      if (!this.clear(pa[0], pa[2], 1) || !this.clear(...xz(at(a, side * ba)), 1)) continue;
      // Doors 4 m wide with a 2 m pillar between.
      const door = (a.s % 6) < 4;
      q.quad(at(a, side * ba, 0), at(b, side * bb, 0), at(b, side * bb, height), at(a, side * ba, height), '#8d939a');
      if (door) {
        const o = 0.03;
        q.quad(at(a, side * (ba - o), 0), at(b, side * (bb - o), 0), at(b, side * (bb - o), 4.2), at(a, side * (ba - o), 4.2), '#2e3237');
      }
      q.quad(at(a, side * ba, height), at(b, side * bb, height), at(b, side * (bb + depth), height), at(a, side * (ba + depth), height), '#b5bac0');
    }
  }

  /** The start-light gantry over the start line. */
  private addGantry(): void {
    const s = this.ss[3];
    const q = this.solid;
    const w = s.halfWidth + 1.5;
    const post = (off: number) =>
      q.box(
        [at(s, off - 0.3, 0, -0.3), at(s, off - 0.3, 0, 0.3), at(s, off + 0.3, 0, 0.3), at(s, off + 0.3, 0, -0.3)],
        [at(s, off - 0.3, 8, -0.3), at(s, off - 0.3, 8, 0.3), at(s, off + 0.3, 8, 0.3), at(s, off + 0.3, 8, -0.3)],
        '#3a3d42',
      );
    post(-w);
    post(w);
    q.box(
      [at(s, -w, 6.6, -0.5), at(s, -w, 6.6, 0.5), at(s, w, 6.6, 0.5), at(s, w, 6.6, -0.5)],
      [at(s, -w, 8, -0.5), at(s, -w, 8, 0.5), at(s, w, 8, 0.5), at(s, w, 8, -0.5)],
      '#24272b',
    );
    // Five light pods facing the grid.
    for (let k = 0; k < 5; k++) {
      const off = (k - 2) * 1.6;
      q.quad(at(s, off - 0.5, 6.3, -0.55), at(s, off + 0.5, 6.3, -0.55), at(s, off + 0.5, 7.9, -0.55), at(s, off - 0.5, 7.9, -0.55), '#111111');
    }
    // Two red lamps in each pod, lit by setStartLights.
    const lamp = new THREE.CircleGeometry(0.3, 14);
    const facing = new THREE.Vector3(-s.tx, 0, -s.ty);
    for (let k = 0; k < 5; k++) {
      const mat = new THREE.MeshBasicMaterial({ color: LAMP_OFF, side: THREE.DoubleSide });
      this.lamps.push(mat);
      for (const h of [7.45, 6.75]) {
        const m = new THREE.Mesh(lamp, mat);
        m.position.set(...at(s, (k - 2) * 1.6, h, -0.58));
        m.lookAt(m.position.clone().add(facing));
        this.group.add(m);
      }
    }
  }

  /** Light the first `n` columns of start lights (0-5: 0 = all out). */
  setStartLights(n: number): void {
    if (n === this.lit) return;
    this.lit = n;
    this.lamps.forEach((m, k) => m.color.set(k < n ? LAMP_ON : LAMP_OFF));
  }

  dispose(): void {
    for (const m of this.lamps) m.dispose();
    this.trackside?.dispose();
    for (const d of this.treeDisposables) d.dispose();
  }

  private addTrees(): void {
    const flora = floraOf(this.track.scenery);
    const map = this.opts.treeMap;
    const spots: TreeSpot[] = [];
    const plant = (x: number, y: number, kind: TreeKind, size = 0.75 + this.rnd() * 0.6) => {
      if (!this.clear(x, y, kind === 'scrub' ? 4 : 7)) return;
      spots.push({ x, y, z: (this.opts.groundAt?.(x, y) ?? 0) - 0.2, kind, s: size, tone: this.rnd() });
    };
    if (map) this.plantFromMap(map, flora, plant);
    // Trees round the lap that no map shows (hedgerows, gardens): many without a map, a few with one.
    const desert = flora === 'desert';
    const step = Math.round(TREE_STEP / 2);
    for (let i = 0; i < this.ss.length; i += step) {
      const t = this.ss[i];
      for (const side of [1, -1] as const) {
        const count = map ? (this.rnd() < (desert ? 0.02 : 0.12) ? 1 : 0) : Math.floor((1 + this.rnd() * 3) * this.opts.trees);
        for (let k = 0; k < count; k++) {
          // Denser near the track.
          const out = this.wall(t, side) + 9 + Math.pow(this.rnd(), 1.6) * TREE_REACH;
          const p = at(t, side * out, 0, (this.rnd() - 0.5) * TREE_STEP);
          plant(p[0], p[2], pickKind(flora, this.rnd));
        }
      }
    }
    const { meshes, disposables } = treeMeshes(spots);
    for (const m of meshes) this.group.add(m);
    this.treeDisposables.push(...disposables);
  }

  /** Real woods planted thickly near the track and thinner further out, parks and orchards sparser, mapped trees where they stand. */
  private plantFromMap(map: TreeMap, flora: Flora, plant: (x: number, y: number, kind: TreeKind, size?: number) => void): void {
    const near: { x: number; y: number; cover: string }[] = [];
    const far: { x: number; y: number; cover: string }[] = [];
    for (const c of map.cells()) {
      if (c.cover === 'water') continue;
      const hit = this.track.query(c.x, c.y);
      const past = hit ? Math.abs(hit.d) - (hit.d >= 0 ? hit.sample.wallR : hit.sample.wallL) : Infinity;
      if (past < 3) continue;
      (past < NEAR_WOOD ? near : far).push(c);
    }
    const weight = (cover: string) => (cover === 'park' ? 0.12 : cover === 'scrub' ? 0.35 : cover === 'orchard' ? 0.7 : 0.85);
    const nearCount = near.reduce((n, c) => n + weight(c.cover), 0);
    const farCount = far.reduce((n, c) => n + weight(c.cover), 0);
    const thin = Math.max(0, Math.min(0.55, (MAP_TREES - nearCount - map.trees.length) / Math.max(1, farCount)));
    const cell = map.cell;
    const one = (c: { x: number; y: number; cover: string }, keep: number) => {
      if (this.rnd() > weight(c.cover) * keep) return;
      // Somewhere in the cell (orchards in their rows: the cell centre).
      const j = c.cover === 'orchard' ? 0 : 0.8;
      const x = c.x + (this.rnd() - 0.5) * cell * j, y = c.y + (this.rnd() - 0.5) * cell * j;
      if (c.cover === 'scrub') plant(x, y, 'scrub');
      else if (c.cover === 'orchard') plant(x, y, flora === 'mediterranean' ? 'olive' : flora === 'tropical' || flora === 'desert' ? 'palm' : 'oak', flora === 'tropical' || flora === 'desert' ? 0.7 + this.rnd() * 0.2 : 0.55 + this.rnd() * 0.2);
      else if (c.cover === 'park') plant(x, y, pickKind(flora, this.rnd, 'broad'));
      else plant(x, y, pickKind(flora, this.rnd, c.cover === 'needle' ? 'needle' : c.cover === 'broad' ? 'broad' : null));
    };
    for (const c of near) one(c, 1);
    for (const c of far) one(c, thin);
    for (const [x, y] of map.trees) plant(x, y, pickKind(flora, this.rnd, 'broad'));
  }

  /** Low hills on the horizon, out past the fog (so not fogged away). */
  private addHills(): void {
    if (this.opts.horizon) return this.addSkyline(this.opts.horizon);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const s of this.ss) {
      minX = Math.min(minX, s.x);
      maxX = Math.max(maxX, s.x);
      minY = Math.min(minY, s.y);
      maxY = Math.max(maxY, s.y);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const radius = Math.hypot(maxX - minX, maxY - minY) / 2 + 900;
    const geo = new THREE.ConeGeometry(1, 1, 5);
    geo.translate(0, 0.5, 0);
    const count = 46;
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ fog: false }), count);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + this.rnd() * 0.1;
      const r = radius + this.rnd() * 300;
      const w = 250 + this.rnd() * 350;
      const h = this.opts.alps ? 260 + this.rnd() * 380 : 60 + this.rnd() * 140;
      m.makeScale(w, h, w).setPosition(cx + Math.cos(a) * r, (this.opts.base ?? 0) - 5, cy + Math.sin(a) * r);
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, c.set(this.opts.hills).offsetHSL(this.rnd() * 0.06 - 0.03, 0, this.rnd() * 0.08 - 0.04));
    }
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  /**
   * The real skyline: a ring of land past the fog whose top rises as high above the horizon, seen
   * from the middle of the circuit, as the real land does in each direction (so the angles, not
   * the heights, match). Jagged by a little noise; nothing where the land is flat or the sea.
   */
  private addSkyline(horizon: number[]): void {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const s of this.ss) {
      minX = Math.min(minX, s.x);
      maxX = Math.max(maxX, s.x);
      minY = Math.min(minY, s.y);
      maxY = Math.max(maxY, s.y);
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const radius = Math.hypot(maxX - minX, maxY - minY) / 2 + 1100;
    const base = (this.opts.base ?? 0) - 5;
    const n = horizon.length;
    const SEG = 180;
    const tan = (b: number) => {
      // Bearing (radians clockwise from north) to the skyline, smoothly between the samples.
      const f = (((b / (Math.PI * 2)) * n) % n + n) % n;
      const i = Math.floor(f), t = f - i;
      const p = (k: number) => horizon[((k % n) + n) % n] / 1000;
      const a = p(i - 1), b0 = p(i), b1 = p(i + 1), c = p(i + 2);
      // Catmull-Rom, never below zero.
      return Math.max(0, b0 + 0.5 * t * (b1 - a + t * (2 * a - 5 * b0 + 4 * b1 - c + t * (3 * (b0 - b1) + c - a))));
    };
    const pos: number[] = [];
    const col: number[] = [];
    const lo = new THREE.Color(this.opts.hills);
    const hi = new THREE.Color(this.opts.hills).lerp(new THREE.Color(this.opts.night ? '#2a3550' : '#a9bccb'), 0.45);
    const c = new THREE.Color();
    let prev: [number, number, number, number] | null = null;
    for (let k = 0; k <= SEG; k++) {
      const b = (k / SEG) * Math.PI * 2;
      const jag = 1 + (this.rnd() - 0.5) * 0.18;
      const h = tan(b) * radius * jag;
      // Game north is -y.
      const x = cx + Math.sin(b) * radius, z = cy - Math.cos(b) * radius;
      const cur: [number, number, number, number] = [x, z, h, b];
      if (prev && (prev[2] > 2 || h > 2)) {
        const top = (p: [number, number, number, number]) => [p[0], base + p[2], p[1]];
        const bot = (p: [number, number, number, number]) => [p[0], base, p[1]];
        const tri = [bot(prev), top(prev), top(cur), bot(prev), top(cur), bot(cur)];
        const shade = [0, 1, 1, 0, 1, 0];
        const hs = [prev[2], prev[2], h, prev[2], h, h];
        tri.forEach((v, i) => {
          pos.push(...v);
          // Lighter and bluer the higher it rises (further away).
          c.copy(lo).lerp(hi, shade[i] * Math.min(1, hs[i] / 400));
          col.push(c.r, c.g, c.b);
        });
      }
      prev = cur;
    }
    if (pos.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    this.treeDisposables.push(geo, mat);
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }
}

function xz(p: [number, number, number]): [number, number] {
  return [p[0], p[2]];
}
