import * as THREE from 'three';
import type { Track, TrackSample } from '../track/track';
import type { Compass, Landmark, SceneryDef } from '../track/types';
import type { Terrain } from './terrain';
import { at, QuadBuilder } from './trackMesh';
import { sphereShowMaterial } from './sphereShow';
import { Riviera, type RivieraKit } from './riviera';
import { Countryside } from './countryside';
import { Venues } from './venues';
import { buildRuins } from './ruins3d';
import type { TreeMap } from '../track/treeMap';

/**
 * What makes each real circuit recognisable in 3D, from the `scenery` block of its track file:
 * the sky (night races, sunset), the land (desert, dunes, forest), mountains, sea, a city, and
 * landmarks such as Monaco's tunnel, Suzuka's bridge or the Las Vegas Sphere. Only looks: the
 * physics never sees any of it. Every piece is a merged mesh or instanced, so it stays cheap.
 */

/** How the sky, light and land look. */
export interface Look {
  skyTop: string;
  skyHorizon: string;
  fogNear: number;
  fogFar: number;
  ambient: number;
  sun: number;
  sunColor: string;
  /** Grass, its mowing stripe and the land outside the walls. */
  grass: string;
  grassStripe: string;
  outside: string;
  /** Trees per spot compared with normal (0 = none). */
  trees: number;
  /** Lit windows and floodlights. */
  night: boolean;
}

export function lookOf(def: SceneryDef | null): Look {
  const look: Look = {
    skyTop: '#5f9bd8',
    skyHorizon: '#cfe2f1',
    fogNear: 220,
    fogFar: 1000,
    ambient: 1.6,
    sun: 1.8,
    sunColor: '#fff6e0',
    grass: '#3f7a35',
    grassStripe: '#468540',
    outside: '#2d5428',
    trees: 1,
    night: false,
  };
  if (def?.land === 'desert') Object.assign(look, { grass: '#c8ad7c', grassStripe: '#ceb485', outside: '#bfa070', trees: 0.15 });
  if (def?.land === 'dunes') Object.assign(look, { grass: '#8f9a5a', grassStripe: '#97a262', outside: '#c9b98a', trees: 0.35 });
  if (def?.land === 'forest') Object.assign(look, { trees: 1.8, outside: '#264a22' });
  if (def?.sky === 'dusk') Object.assign(look, { skyTop: '#41558f', skyHorizon: '#eaa77a', ambient: 1.3, sun: 1.3, sunColor: '#ffb27a', fogFar: 900 });
  if (def?.sky === 'night') Object.assign(look, { skyTop: '#060a1a', skyHorizon: '#1d2740', ambient: 1.35, sun: 0.5, sunColor: '#bcd0ff', fogNear: 160, fogFar: 800, night: true });
  return look;
}

/** Sea and water beside the track (from the scenery block), with their water levels. */
export interface Water {
  seas: { dx: number; dy: number; from: number; level: number }[];
  bands: { from: number; to: number; side: number; gap: number; width: number; d0: number; d1: number; level: number; boats: boolean }[];
  /** Real lakes and rivers from the track's map (OpenStreetMap): their cells and each one's level. */
  lakes: { map: TreeMap; body: Int32Array; levels: number[] } | null;
  /** The water level at a point, or null on land. */
  levelAt(x: number, y: number, margin?: number): number | null;
}

/** Real lakes and rivers under this many cells (ditches, garden ponds) are left out. */
const MIN_LAKE_CELLS = 6;

export function waterOf(track: Track, map: TreeMap | null = null): Water {
  const ss = track.samples;
  const n = ss.length;
  const def = track.scenery;
  const minGround = Math.min(...ss.map((s) => s.ground));
  const seas: Water['seas'] = [];
  if (def?.sea) {
    const [dx, dy] = COMPASS_DIR[def.sea];
    let max = -Infinity;
    for (const s of ss) max = Math.max(max, s.x * dx + s.y * dy + Math.max(s.wallL, s.wallR));
    seas.push({ dx, dy, from: max + 40, level: minGround - 1 });
  }
  const bands: Water['bands'] = [];
  for (const l of def?.landmarks ?? []) {
    if (l.type !== 'water') continue;
    const side = l.side === 'left' ? -1 : 1;
    const gap = l.gap ?? 6;
    const width = l.width ?? 150;
    const a = Math.floor((l.from ?? 0) * n);
    const len = (((Math.floor((l.to ?? 0) * n) - a) % n) + n) % n;
    let d0 = Infinity, d1 = 0, level = Infinity;
    for (let k = 0; k <= len; k++) {
      const s = ss[(a + k) % n];
      const w = (side > 0 ? s.wallR : s.wallL) + gap;
      d0 = Math.min(d0, w);
      d1 = Math.max(d1, w + width);
      level = Math.min(level, s.ground - 0.4);
    }
    bands.push({ from: l.from ?? 0, to: l.to ?? 0, side, gap, width, d0, d1, level, boats: !!l.boats });
  }
  // Each lake sits a metre under the lowest road beside any part of it.
  let lakes: Water['lakes'] = null;
  if (map) {
    const { body, count } = map.waterBodies();
    const levels = new Array<number>(count).fill(Infinity);
    const size = new Array<number>(count).fill(0);
    for (let i = 0; i < body.length; i++) {
      const b = body[i];
      if (b < 0) continue;
      size[b]++;
      const cx = i % map.w, cy = (i - cx) / map.w;
      const hit = track.query(map.x0 + (cx + 0.5) * map.cell, map.y0 + (cy + 0.5) * map.cell);
      if (hit) levels[b] = Math.min(levels[b], hit.sample.ground - 1);
    }
    for (let i = 0; i < body.length; i++) if (body[i] >= 0 && (size[body[i]] < MIN_LAKE_CELLS || !Number.isFinite(levels[body[i]]))) body[i] = -1;
    if (size.some((n) => n >= MIN_LAKE_CELLS)) lakes = { map, body, levels };
  }
  const lakeAt = (x: number, y: number): number | null => {
    if (!lakes) return null;
    const i = lakes.map.index(x, y);
    return i >= 0 && lakes.body[i] >= 0 ? lakes.levels[lakes.body[i]] : null;
  };
  return {
    seas,
    bands,
    lakes,
    levelAt(x, y, margin = 0) {
      for (const s of seas) if (x * s.dx + y * s.dy > s.from - margin) return s.level;
      if (lakes) {
        const l = lakeAt(x, y) ?? (margin > 0 ? (lakeAt(x + margin, y) ?? lakeAt(x - margin, y) ?? lakeAt(x, y + margin) ?? lakeAt(x, y - margin)) : null);
        if (l !== null) return l;
      }
      if (bands.length === 0) return null;
      const hit = track.query(x, y);
      if (!hit) return null;
      for (const w of bands) {
        const f = hit.s / track.length;
        const inRange = w.from <= w.to ? f >= w.from && f <= w.to : f >= w.from || f <= w.to;
        const off = hit.d * w.side;
        if (inRange && off > w.d0 - margin && off < w.d1 + margin) return w.level;
      }
      return null;
    },
  };
}

const COMPASS_DIR: Record<Compass, [number, number]> = {
  N: [0, -1],
  NE: [Math.SQRT1_2, -Math.SQRT1_2],
  E: [1, 0],
  SE: [Math.SQRT1_2, Math.SQRT1_2],
  S: [0, 1],
  SW: [-Math.SQRT1_2, Math.SQRT1_2],
  W: [-1, 0],
  NW: [-Math.SQRT1_2, -Math.SQRT1_2],
};

const STONE = '#c9b083';
const BUILDING_TINTS = ['#9aa3ad', '#7d8894', '#b8c0c8', '#6e7a86', '#a59c8e', '#8a94a6'];

function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Windows: a grid of panes, lit at night through the emissive map. */
function windowsTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a2f36';
  ctx.fillRect(0, 0, 64, 128);
  const r = rng(99);
  for (let y = 2; y < 128; y += 6) {
    for (let x = 2; x < 64; x += 8) {
      ctx.fillStyle = r() < 0.6 ? '#ffe2a0' : '#3b4450';
      ctx.fillRect(x, y, 5, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Landmarks {
  readonly group = new THREE.Group();
  private readonly solid = new QuadBuilder();
  private readonly glow = new QuadBuilder();
  private readonly ss: TrackSample[];
  private readonly n: number;
  private readonly rnd: () => number;
  /** Footprints kept free of trees and stands: circles, and water. */
  private readonly circles: { x: number; y: number; r: number }[] = [];
  private readonly buildings: { x: number; y: number; w: number; d: number; h: number; angle: number; far?: boolean }[] = [];
  private readonly disposables: { dispose(): void }[] = [];
  /** Street-circuit landmarks (Monaco): facades, casino, rock, pool, palms. */
  private readonly riviera: Riviera;
  /** Country landmarks: villages, wind turbines, castles. */
  private readonly country: Countryside;
  /** Real buildings by the track: stadium, dome, theme-park roof. */
  private readonly venues: Venues;
  /** Animated LED screens (the Sphere). */
  private readonly shows: THREE.ShaderMaterial[] = [];

  constructor(
    private readonly track: Track,
    private readonly look: Look,
    private readonly terrain: Terrain,
    private readonly water: Water,
  ) {
    this.ss = track.samples;
    this.n = this.ss.length;
    this.rnd = rng(track.length * 7 + 3);
    const def = track.scenery;
    const kit: RivieraKit = {
      ss: this.ss,
      solid: this.solid,
      rnd: this.rnd,
      night: look.night,
      wall: (s, side) => this.wall(s, side),
      clear: (x, y, margin) => this.clear(x, y, margin),
      blocked: (x, y, margin) => this.blockedBy(x, y, margin),
      range: (from, to, step) => this.range(from, to, step),
      sample: (f) => this.sample(f),
      spot: (s, side, gap, r) => this.spot(s, side, gap, r),
      groundAt: (x, y) => terrain.heightAt(x, y),
      keep: (x, y, r) => this.circles.push({ x, y, r }),
      add: (obj, ...d) => {
        this.group.add(obj);
        this.disposables.push(...d);
      },
      pitSide: (s, side) => track.onPitSide(s, side) || (s.pit && (track.pit?.side ?? 0) === side) || s.pitWall,
    };
    this.riviera = new Riviera(kit);
    this.country = new Countryside(kit);
    this.venues = new Venues(kit);
    for (const sea of water.seas) this.addSea(sea);
    if (water.lakes) this.addLakes(water.lakes);
    // Landmarks first, so the boats keep out of what's built over the water (a pool).
    if (def?.ruins) buildRuins(def.ruins, track, this.solid, (x, y) => terrain.heightAt(x, y), (x, y, r) => this.circles.push({ x, y, r }));
    for (const l of def?.landmarks ?? []) this.add(l);
    for (const band of water.bands) this.addWater(band);
    this.riviera.build();
    this.country.build();
    if (def?.city) this.addCity(def.city === true ? null : def.city);
    if (def?.downtown) this.addDowntown(def.downtown);
    if (def?.mountain) this.addMountain(def.mountain);
    if (this.ss.some((s) => s.deck)) this.addBridgePillars();
    if (look.night) this.addFloodlights();
    this.addBuildings();
    const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.disposables.push(solidMat, glowMat);
    if (!this.solid.empty) this.mesh(this.solid.build(), solidMat);
    if (!this.glow.empty) this.mesh(this.glow.build(), glowMat);
  }

  /** Somewhere trees and stands must keep away from (water, buildings, landmarks). */
  blocked(x: number, y: number, margin = 4): boolean {
    return this.blockedBy(x, y, margin) || this.riviera.inLot(x, y, margin);
  }

  private blockedBy(x: number, y: number, margin: number): boolean {
    for (const c of this.circles) if (Math.hypot(x - c.x, y - c.y) < c.r + margin) return true;
    return this.water.levelAt(x, y, margin) !== null;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  /** Move the animations on (seconds since the view opened). */
  update(time: number): void {
    for (const m of this.shows) m.uniforms.time.value = time;
    this.country.update(time);
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    this.group.add(m);
    this.disposables.push(geo);
    return m;
  }

  private sample(f: number): TrackSample {
    return this.ss[((Math.floor(f * this.n) % this.n) + this.n) % this.n];
  }

  private index(f: number): number {
    return ((Math.floor(f * this.n) % this.n) + this.n) % this.n;
  }

  /** Sample indices from lap share `from` to `to` (wrapping past the line). */
  private range(from: number, to: number, step = 1): number[] {
    const a = this.index(from);
    // 0 to 1 is the whole lap, not nothing.
    const len = to - from >= 1 ? this.n - 1 : (((this.index(to) - a) % this.n) + this.n) % this.n;
    const out: number[] = [];
    for (let k = 0; k <= len; k += step) out.push((a + k) % this.n);
    return out;
  }

  private wall(s: TrackSample, side: number): number {
    return side > 0 ? s.wallR : s.wallL;
  }


  /** Clear of every part of the track's walls by `margin` (m). */
  private clear(x: number, y: number, margin: number): boolean {
    const hit = this.track.query(x, y);
    if (!hit) return true;
    const wall = hit.d >= 0 ? hit.sample.wallR : hit.sample.wallL;
    return Math.abs(hit.d) - wall > margin;
  }

  /** A spot `gap` m past the wall, clear of the whole track by radius r (further out if needed). */
  private spot(s: TrackSample, side: number, gap: number, r: number): [number, number, number] | null {
    for (let k = 0; k < 6; k++) {
      const p = at(s, side * (this.wall(s, side) + gap + r + k * r));
      if (this.clear(p[0], p[2], r + 3)) return p;
    }
    // Shows when adding landmarks to a track file: the spot is too close to the rest of the track.
    console.warn(`${this.track.name}: no room for a landmark at ${(s.s / this.track.length).toFixed(2)} of the lap`);
    return null;
  }

  private add(l: Landmark): void {
    const side = l.side === 'left' ? -1 : 1;
    switch (l.type) {
      case 'tunnel':
        return this.addTunnel(l.from ?? 0, l.to ?? 0);
      case 'hotel':
        return this.addHotel(l.at ?? 0);
      case 'wheel':
        return this.addWheel(l.at ?? 0, side, l.gap ?? 60, l.size ?? 25);
      case 'sphere':
        return this.addSphere(l.at ?? 0, side, l.gap ?? 80, l.size ?? 40);
      case 'flames':
        return this.addFlames(l.at ?? 0, side, l.gap ?? 200, l.size ?? 100);
      case 'sands':
        return this.addSands(l.at ?? 0, side, l.gap ?? 300, l.size ?? 110);
      case 'walls':
        return this.addCityWalls(l.from ?? 0, l.to ?? 0, side, l.gap ?? 2);
      case 'strip':
        return this.addStrip(l.from ?? 0, l.to ?? 0, l.gap ?? 25);
      case 'sign':
        return this.addSign(l.at ?? 0, side, l.text ?? '');
      case 'wallText':
        return this.addWallText(l.at ?? 0, side, l.text ?? '');
      case 'tower':
        return this.addTower(l.at ?? 0, side, l.gap ?? 60, l.size ?? 45);
      case 'pagoda':
        return this.addPagoda(l.at ?? 0, side, l.gap ?? 30, l.size ?? 40);
      case 'facades':
        return this.riviera.addFacades(l.from ?? 0, l.to ?? 0, side, l.gap ?? 3, l.style === 'downtown' ? 'downtown' : 'riviera', l.size ?? (l.style === 'downtown' ? 60 : 36));
      case 'casino':
        return this.riviera.addCasino(l.at ?? 0, side, l.gap ?? 16);
      case 'rock':
        return this.riviera.addRock(l.at ?? 0, side, l.gap ?? 200, l.size ?? 70);
      case 'pool':
        return this.riviera.addPool(l.at ?? 0, side, l.gap ?? 7);
      case 'village':
        return this.country.addVillage(l.at ?? 0, side, l.gap ?? 60, l.size ?? 50);
      case 'turbines':
        return this.country.addTurbines(l.from ?? 0, l.to ?? 0, side, l.gap ?? 150, l.size ?? 60);
      case 'castle':
        return this.country.addCastle(l.at ?? 0, side, l.gap ?? 80, l.size ?? 50);
      case 'arena':
        return this.venues.addArena(l.at ?? 0, side, l.gap ?? 20, l.size ?? 65);
      case 'dome':
        return this.venues.addDome(l.at ?? 0, side, l.gap ?? 40, l.size ?? 26);
      case 'roof':
        return this.venues.addRoof(l.at ?? 0, side, l.gap ?? 60, l.size ?? 110);
      case 'palms':
        return this.riviera.addPalms(l.from ?? 0, l.to ?? 0, side, l.gap ?? 2.5);
      // 'water' is drawn from waterOf; 'crossover' is in the track's heights; 'stadium' is built with the other stands (Scenery3d).
    }
  }

  /** A roof over the track with lights along it, walls up to the roof (Monaco). */
  private addTunnel(from: number, to: number): void {
    const roof = 6.5;
    const idx = this.range(from, to);
    for (let k = 0; k < idx.length - 1; k++) {
      const a = this.ss[idx[k]];
      const b = this.ss[idx[k + 1]];
      const la = -(a.wallL + 0.5), ra = a.wallR + 0.5;
      const lb = -(b.wallL + 0.5), rb = b.wallR + 0.5;
      // Ceiling (seen from below), the roof top and the side walls above the barriers.
      this.solid.quad(at(a, la, roof), at(b, lb, roof), at(b, rb, roof), at(a, ra, roof), '#3a3b40');
      this.solid.quad(at(a, la, roof + 1.5), at(b, lb, roof + 1.5), at(b, rb, roof + 1.5), at(a, ra, roof + 1.5), '#8f969c');
      for (const [oa, ob] of [[la, lb], [ra, rb]]) {
        this.solid.quad(at(a, oa, 1.1), at(b, ob, 1.1), at(b, ob, roof + 1.5), at(a, oa, roof + 1.5), '#5b5e63');
      }
      // A line of lights down the middle of the ceiling.
      if (k % 4 === 0) this.glow.quad(at(a, -0.6, roof - 0.05), at(b, -0.6, roof - 0.05), at(b, 0.6, roof - 0.05), at(a, 0.6, roof - 0.05), '#ffe7b0');
    }
    // A lighter face round each mouth.
    for (const i of [idx[0], idx[idx.length - 1]]) {
      const s = this.ss[i];
      const l = -(s.wallL + 0.5), r = s.wallR + 0.5;
      this.solid.quad(at(s, l - 3, roof), at(s, r + 3, roof), at(s, r + 3, roof + 3), at(s, l - 3, roof + 3), '#d8d2c4');
    }
  }

  /** Water beside the track (a harbour or a lake), with boats moored in it. */
  /** Water beside the track (a harbour or a lake), with boats moored in it, at its own level. */
  private addWater(w: Water['bands'][number]): void {
    const idx = this.range(w.from, w.to);
    const water = new QuadBuilder();
    const color = this.look.night ? '#0f2438' : '#2c6e94';
    const { side, gap, width, level } = w;
    for (let k = 0; k < idx.length - 1; k++) {
      const a = this.ss[idx[k]];
      const b = this.ss[idx[k + 1]];
      const a0 = this.wall(a, side) + gap, b0 = this.wall(b, side) + gap;
      // (at() adds each sample's road height; the water is flat.)
      const la = level - a.z, lb = level - b.z;
      water.quad(at(a, side * a0, la), at(b, side * b0, lb), at(b, side * (b0 + width), lb), at(a, side * (a0 + width), la), color, true);
      // Quay wall along the near edge, up to the road.
      this.solid.quad(at(a, side * a0, la - 1), at(b, side * b0, lb - 1), at(b, side * b0, 0.02), at(a, side * a0, 0.02), '#b9b3a6');
    }
    this.mesh(water.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    if (w.boats) this.addBoats(idx, w);
  }

  /**
   * A harbour full of boats: yachts moored stern-to along the quay, superyachts with stepped decks
   * and helipads side-on further out, sailing boats with tall masts. Each takes its own berth.
   */
  private addBoats(idx: number[], w: Water['bands'][number]): void {
    const { side, gap, width, level } = w;
    const free = (s: TrackSample, o: number, a: number, r: number) => {
      const p = at(s, side * o, 0, a);
      return !this.circles.some((c) => Math.hypot(p[0] - c.x, p[2] - c.y) < c.r + r);
    };
    // Inner row: stern to the quay, one every few metres.
    let berth = 0;
    for (let k = 0; k < idx.length; k++) {
      const s = this.ss[idx[k]];
      berth -= 2;
      if (berth > 0) continue;
      const sail = this.rnd() < 0.2;
      const len = sail ? 10 + this.rnd() * 6 : 13 + this.rnd() * 17;
      const beam = len * (sail ? 0.3 : 0.27);
      const o0 = this.wall(s, side) + gap + 1;
      if (o0 + len > this.wall(s, side) + gap + width - 4 || !free(s, o0 + len / 2, 0, len / 2)) {
        berth = 4;
        continue;
      }
      berth = beam + 1.5 + (this.rnd() < 0.15 ? 6 : 0);
      this.vessel(s, side, level, { out: true, o: o0, a: 0, len, beam, kind: sail ? 'sail' : 'yacht' });
    }
    // Outer row: superyachts side-on.
    let a = 0;
    for (let k = 0; k < idx.length; k++) {
      a -= 2;
      if (a > 0) continue;
      const s = this.ss[idx[k]];
      const len = 40 + this.rnd() * 32;
      const beam = len * 0.17;
      const o = this.wall(s, side) + gap + 44 + this.rnd() * Math.max(0, Math.min(width - 60, 50));
      if (o + beam > this.wall(s, side) + gap + width - 2 || !free(s, o, 0, len / 2)) {
        a = 6;
        continue;
      }
      a = len + 12 + this.rnd() * 20;
      this.vessel(s, side, level, { out: false, o, a: -len / 2, len, beam, kind: 'super' });
    }
  }

  /** One boat: hull with a pointed bow, decks, windows; `out` = bow pointing away from the quay. */
  private vessel(s: TrackSample, side: number, level: number, b: { out: boolean; o: number; a: number; len: number; beam: number; kind: 'yacht' | 'super' | 'sail' }): void {
    const lift = level - s.z;
    // u along the boat from the stern, v across it.
    const p = (u: number, v: number, h: number) => (b.out ? at(s, side * (b.o + u), h + lift, b.a + v) : at(s, side * (b.o + v), h + lift, b.a + u));
    const q = this.solid;
    const box = (u0: number, u1: number, v0: number, v1: number, h0: number, h1: number, c: string, taper = 0, bowNarrow = 1) =>
      q.box(
        [p(u0, v0 * (1 - taper), h0), p(u0, v1 * (1 - taper), h0), p(u1, v1 * (1 - taper) * bowNarrow, h0), p(u1, v0 * (1 - taper) * bowNarrow, h0)],
        [p(u0, v0, h1), p(u0, v1, h1), p(u1, v1 * bowNarrow, h1), p(u1, v0 * bowNarrow, h1)],
        c,
      );
    const L = b.len, B = b.beam / 2;
    const dark = this.look.night ? '#ffe3a8' : '#1d2630';
    const hullColor = b.kind === 'super' ? (this.rnd() < 0.4 ? '#1b2a44' : '#f7f7f5') : b.kind === 'sail' ? (this.rnd() < 0.3 ? '#203a5c' : '#f4f4f2') : '#f7f7f5';
    const free = b.kind === 'super' ? 3 : 1.4;
    // Hull: the main body, then the bow coming to a point.
    box(0, L * 0.72, -B, B, -0.8, free, hullColor, 0.25);
    box(L * 0.72, L, -B, B, -0.8, free, hullColor, 0.25, 0.08);
    // Waterline stripe and deck.
    box(-0.05, L * 0.72, -B - 0.05, B + 0.05, free - 0.5, free - 0.2, b.kind === 'super' ? '#c9a548' : '#2a4f7a');
    q.quad(p(0, -B, free + 0.01), p(L * 0.72, -B, free + 0.01), p(L * 0.72, B, free + 0.01), p(0, B, free + 0.01), '#c8a77a');
    if (b.kind === 'sail') {
      box(L * 0.35, L * 0.65, -B * 0.6, B * 0.6, free, free + 1, '#e8eaec');
      box(L * 0.5 - 0.1, L * 0.5 + 0.1, -0.1, 0.1, free, free + L * 1.1, '#d9dde1');
      box(L * 0.2, L * 0.5, -0.06, 0.06, free + 1.6, free + 1.8, '#d9dde1');
      return;
    }
    // Decks stepping back towards the stern, each with a band of dark glass.
    const decks = b.kind === 'super' ? 3 + Math.floor(this.rnd() * 2) : 1 + Math.floor(this.rnd() * 2);
    const dh = b.kind === 'super' ? 2.8 : 1.7;
    for (let d = 0; d < decks; d++) {
      const u0 = L * (0.12 + d * 0.05);
      const u1 = L * (0.72 - d * 0.1);
      const w = B * (0.9 - d * 0.08);
      const h0 = free + d * dh;
      box(u0, u1, -w, w, h0, h0 + dh, '#f4f4f2');
      box(u0 + 0.3, u1 - 0.3, -w - 0.03, w + 0.03, h0 + dh * 0.35, h0 + dh * 0.8, dark);
    }
    const topH = free + decks * dh;
    // Mast with radar, and (superyachts) a helipad on the foredeck.
    const mast = b.kind === 'super' ? 6 : 2.5;
    box(L * 0.45, L * 0.47, -0.15, 0.15, topH, topH + mast, '#e8eaec');
    box(L * 0.42, L * 0.5, -1, 1, topH + mast * 0.7, topH + mast * 0.7 + 0.2, '#e8eaec');
    if (b.kind === 'super') {
      const hc = L * 0.8;
      const pad = B * 0.6;
      q.quad(p(hc - pad, -pad, free + 0.05), p(hc + pad, -pad, free + 0.05), p(hc + pad, pad, free + 0.05), p(hc - pad, pad, free + 0.05), '#3c4248');
      q.quad(p(hc - pad * 0.5, -0.25, free + 0.08), p(hc + pad * 0.5, -0.25, free + 0.08), p(hc + pad * 0.5, 0.25, free + 0.08), p(hc - pad * 0.5, 0.25, free + 0.08), '#ffffff');
      q.quad(p(hc - 0.25, -pad * 0.5, free + 0.08), p(hc + 0.25, -pad * 0.5, free + 0.08), p(hc + 0.25, pad * 0.5, free + 0.08), p(hc - 0.25, pad * 0.5, free + 0.08), '#ffffff');
    }
  }

  /** Sea beyond the circuit, from the shore line outwards. */
  /** Real lakes and rivers (from the map): a flat quad per run of water cells along each row, at the lake's level. */
  private addLakes(lakes: NonNullable<Water['lakes']>): void {
    const { map, body, levels } = lakes;
    const q = new QuadBuilder();
    const color = this.look.night ? '#0d1e30' : '#2f6e8c';
    for (let cy = 0; cy < map.h; cy++) {
      for (let cx = 0; cx < map.w; ) {
        const b = body[cy * map.w + cx];
        if (b < 0) {
          cx++;
          continue;
        }
        let n = 1;
        while (cx + n < map.w && body[cy * map.w + cx + n] === b) n++;
        const x0 = map.x0 + cx * map.cell, x1 = x0 + n * map.cell;
        const y0 = map.y0 + cy * map.cell, y1 = y0 + map.cell;
        const h = levels[b];
        q.quad([x0, h, y0], [x1, h, y0], [x1, h, y1], [x0, h, y1], color, true);
        cx += n;
      }
    }
    if (!q.empty) this.mesh(q.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  }

  private addSea(sea: Water['seas'][number]): void {
    const { dx, dy, from, level } = sea;
    const px = -dy, py = dx;
    const c = (along: number, across: number): [number, number, number] => [dx * along + px * across, level, dy * along + py * across];
    const q = new QuadBuilder();
    q.quad(c(from, -8000), c(from, 8000), c(from + 6000, 8000), c(from + 6000, -8000), this.look.night ? '#0d1e30' : '#2a6a90', true);
    this.mesh(q.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  }

  /** A building spanning the track: two blocks and a bridge between them (Yas Marina hotel). */
  private addHotel(f: number): void {
    const i = this.index(f);
    const s = this.ss[i];
    const L = s.wallL + 3, R = s.wallR + 3;
    const box = (o0: number, o1: number, a0: number, a1: number, h0: number, h1: number, c: string, q = this.solid) =>
      q.box(
        [at(s, o0, h0, a0), at(s, o0, h0, a1), at(s, o1, h0, a1), at(s, o1, h0, a0)],
        [at(s, o0, h1, a0), at(s, o0, h1, a1), at(s, o1, h1, a1), at(s, o1, h1, a0)],
        c,
      );
    // Blocks either side as deep as fits before another part of the track.
    const depth = (sideSign: number, inner: number) => {
      for (const d of [30, 18, 10]) {
        const ok = [-35, 0, 35].every((a) => {
          const p = at(s, sideSign * (inner + d), 0, a);
          return this.clear(p[0], p[2], 2);
        });
        if (ok) return d;
      }
      return 0;
    };
    const dl = depth(-1, L);
    const dr = depth(1, R);
    if (dl === 0 || dr === 0) return;
    box(-L - dl, -L, -35, 35, 0, 28, '#e9edf0');
    box(R, R + dr, -35, 35, 0, 28, '#e9edf0');
    box(-L, R, -14, 14, 11, 28, '#dfe4e8');
    // The lit band of the shell along the bridge.
    box(-L - dl - 0.2, R + dr + 0.2, -14.2, 14.2, 25, 26.5, this.look.night ? '#5fb7ff' : '#9fc9e6', this.glow);
    for (const o of [-L - dl / 2, R + dr / 2]) {
      const p = at(s, o, 0);
      this.circles.push({ x: p[0], y: p[2], r: 40 });
    }
  }

  /** Big wheel facing the track. */
  private addWheel(f: number, side: number, gap: number, radius: number): void {
    const s = this.sample(f);
    const p = this.spot(s, side, gap, radius * 0.5);
    if (!p) return;
    const g = new THREE.Group();
    const cy = radius + 6;
    const steel = new THREE.MeshLambertMaterial({ color: '#e6e8ea' });
    const ring = new THREE.TorusGeometry(radius, Math.max(0.4, radius * 0.025), 6, 48);
    const ringMesh = new THREE.Mesh(ring, steel);
    ringMesh.position.y = cy;
    g.add(ringMesh);
    const spoke = new THREE.CylinderGeometry(0.25, 0.25, radius * 2, 4);
    for (let k = 0; k < 8; k++) {
      const m = new THREE.Mesh(spoke, steel);
      m.position.y = cy;
      m.rotation.z = (k / 8) * Math.PI;
      g.add(m);
    }
    const leg = new THREE.CylinderGeometry(0.6, 0.9, Math.hypot(cy, radius * 0.45), 6);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(leg, steel);
      m.position.set(sx * radius * 0.22, cy / 2, sz * 2.5);
      m.rotation.z = sx * Math.atan2(radius * 0.45, cy);
      g.add(m);
    }
    const cabin = new THREE.BoxGeometry(2.4, 2.4, 2.4);
    const cabinMat = new THREE.MeshBasicMaterial({ color: this.look.night ? '#9fe3ff' : '#5aa9d6' });
    const cabins = new THREE.InstancedMesh(cabin, cabinMat, 28);
    const m4 = new THREE.Matrix4();
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      cabins.setMatrixAt(k, m4.makeTranslation(Math.cos(a) * radius, cy + Math.sin(a) * radius - 1.5, 0));
    }
    g.add(cabins);
    g.position.set(p[0], this.terrain.heightAt(p[0], p[2]), p[2]);
    // Face the track: the wheel's flat side towards the road.
    g.rotation.y = Math.atan2(s.tx, s.ty) + Math.PI / 2;
    this.group.add(g);
    this.disposables.push(steel, ring, spoke, leg, cabin, cabinMat);
    this.circles.push({ x: p[0], y: p[2], r: radius * 0.5 + 6 });
  }

  /** An observation tower with red streamers fanning out from its top to the ground (COTA). */
  private addTower(f: number, side: number, gap: number, height: number): void {
    const s = this.sample(f);
    const r = height * 0.45;
    const p = this.spot(s, side, gap, r);
    if (!p) return;
    const g = this.terrain.heightAt(p[0], p[2]);
    const pt = (dx: number, h: number, dz: number): [number, number, number] => [p[0] + dx, g + h, p[2] + dz];
    const box = (w: number, h0: number, h1: number, c: string) =>
      this.solid.box([pt(-w, h0, -w), pt(-w, h0, w), pt(w, h0, w), pt(w, h0, -w)], [pt(-w, h1, -w), pt(-w, h1, w), pt(w, h1, w), pt(w, h1, -w)], c);
    box(1.6, -1, height, '#d9dde1');
    box(5.5, height * 0.82, height * 0.86, '#3a3d42');
    box(5.2, height * 0.86, height * 0.9, this.look.night ? '#9fd4ff' : '#4a6a86');
    box(5.6, height * 0.9, height * 0.92, '#e8eaec');
    // Streamers: from the top of the shaft down to a ring on the ground.
    const n = 18;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const b = a + 0.06;
      const top = height * 0.98;
      this.solid.quad(pt(Math.cos(a) * 1.6, top, Math.sin(a) * 1.6), pt(Math.cos(b) * 1.6, top, Math.sin(b) * 1.6), pt(Math.cos(b + 0.03) * r, 0, Math.sin(b + 0.03) * r), pt(Math.cos(a) * r, 0, Math.sin(a) * r), '#c8102e');
    }
    this.circles.push({ x: p[0], y: p[2], r: r + 4 });
  }

  /** Stacked glass floors under wide white roofs, a mast on top (the Indianapolis Pagoda). */
  private addPagoda(f: number, side: number, gap: number, height: number): void {
    const s = this.sample(f);
    const p = this.spot(s, side, gap, 12);
    if (!p) return;
    const g = this.terrain.heightAt(p[0], p[2]);
    const floors = 9;
    const fh = height / floors;
    const cos = s.tx, sin = s.ty;
    // Long side along the straight.
    const pt = (a: number, h: number, o: number): [number, number, number] => [p[0] + cos * a + s.nx * o, g + h, p[2] + sin * a + s.ny * o];
    const box = (la: number, lo: number, h0: number, h1: number, c: string) =>
      this.solid.box([pt(-la, h0, -lo), pt(-la, h0, lo), pt(la, h0, lo), pt(la, h0, -lo)], [pt(-la, h1, -lo), pt(-la, h1, lo), pt(la, h1, lo), pt(la, h1, -lo)], c);
    box(11, 8, -2, 0.2, '#b4b9be');
    for (let k = 0; k < floors; k++) {
      const shrink = 1 - k * 0.055;
      const h0 = k * fh;
      box(9 * shrink, 6 * shrink, h0, h0 + fh * 0.8, this.look.night ? '#ffe3a8' : '#3c5a74');
      box(11 * shrink, 7.5 * shrink, h0 + fh * 0.8, h0 + fh, '#eef0f2');
    }
    box(0.2, 0.2, height, height + 10, '#9aa1a8');
    this.circles.push({ x: p[0], y: p[2], r: 16 });
  }

  /** A huge sphere covered in a glowing picture (the Las Vegas Sphere). */
  private addSphere(f: number, side: number, gap: number, radius: number): void {
    const s = this.sample(f);
    const p = this.spot(s, side, gap, radius);
    if (!p) return;
    const geo = new THREE.SphereGeometry(radius, 48, 24);
    // The LED show, animated by update().
    const mat = sphereShowMaterial();
    this.shows.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p[0], this.terrain.heightAt(p[0], p[2]) + radius * 0.85, p[2]);
    // The show (u = 0.5 of the sphere, its local +x) faces the nearest bit of track.
    m.rotation.y = Math.atan2(-(s.y - p[2]), s.x - p[0]);
    this.group.add(m);
    this.disposables.push(geo, mat);
    this.circles.push({ x: p[0], y: p[2], r: radius + 4 });
  }

  /** Three flame-shaped glass towers on a hill (Baku). */
  private addFlames(f: number, side: number, gap: number, height: number): void {
    const s = this.sample(f);
    const base = this.spot(s, side, gap, height * 0.6);
    if (!base) return;
    const profile = [0, 0.15, 0.35, 0.55, 0.75, 0.9, 1].map((t) => new THREE.Vector2(t < 1 ? 0.16 * Math.sin(Math.PI * (0.25 + t * 0.75)) + 0.02 : 0, t));
    const geo = new THREE.LatheGeometry(profile, 10);
    const mat = new THREE.MeshLambertMaterial({ color: this.look.night ? '#ff8a3a' : '#4f86b8', flatShading: true });
    const hill = new THREE.ConeGeometry(1, 1, 8);
    const hillMat = new THREE.MeshLambertMaterial({ color: '#8d8a6a', flatShading: true });
    const hillMesh = new THREE.Mesh(hill, hillMat);
    hillMesh.scale.set(height * 0.9, height * 0.18, height * 0.9);
    const ground = this.terrain.heightAt(base[0], base[2]);
    hillMesh.position.set(base[0], ground + height * 0.09 - 1, base[2]);
    this.group.add(hillMesh);
    [[0, 0, 1], [-0.28, 0.2, 0.86], [0.28, 0.25, 0.8]].forEach(([dx, dz, k]) => {
      const m = new THREE.Mesh(geo, mat);
      const hgt = height * k;
      m.scale.set(hgt, hgt, hgt * 0.7);
      m.position.set(base[0] + dx * height, ground + height * 0.15, base[2] + dz * height);
      this.group.add(m);
    });
    this.disposables.push(geo, mat, hill, hillMat);
    this.circles.push({ x: base[0], y: base[2], r: height * 0.9 });
  }

  /** Three towers joined by a long park on the roof (Marina Bay Sands). */
  private addSands(f: number, side: number, gap: number, height: number): void {
    const s = this.sample(f);
    const c = this.spot(s, side, gap, height * 0.35);
    if (!c) return;
    const q = this.solid;
    const g = this.terrain.heightAt(c[0], c[2]);
    const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, color: string) =>
      q.box(
        [[c[0] + x0, g + y0, c[2] + z0], [c[0] + x1, g + y0, c[2] + z0], [c[0] + x1, g + y0, c[2] + z1], [c[0] + x0, g + y0, c[2] + z1]],
        [[c[0] + x0, g + y1, c[2] + z0], [c[0] + x1, g + y1, c[2] + z0], [c[0] + x1, g + y1, c[2] + z1], [c[0] + x0, g + y1, c[2] + z1]],
        color,
      );
    const w = height * 0.18;
    for (const k of [-1, 0, 1]) box(k * w * 2.2 - w / 2, k * w * 2.2 + w / 2, -w * 0.3, w * 0.3, 0, height, '#cfd6dc');
    box(-w * 3.6, w * 3.2, -w * 0.45, w * 0.45, height, height + w * 0.22, '#e8ecef');
    this.circles.push({ x: c[0], y: c[2], r: w * 4 });
  }

  /** Old stone city walls with crenellations and round towers, beside the track (Baku). */
  private addCityWalls(from: number, to: number, side: number, gap: number): void {
    const idx = this.range(from, to);
    const H = 9;
    const T = 2.5;
    for (let k = 0; k < idx.length - 1; k++) {
      const a = this.ss[idx[k]];
      const b = this.ss[idx[k + 1]];
      const a0 = this.wall(a, side) + gap, b0 = this.wall(b, side) + gap;
      const q = this.solid;
      q.box(
        [at(a, side * a0, 0), at(b, side * b0, 0), at(b, side * (b0 + T), 0), at(a, side * (a0 + T), 0)],
        [at(a, side * a0, H), at(b, side * b0, H), at(b, side * (b0 + T), H), at(a, side * (a0 + T), H)],
        STONE,
      );
      // Merlons every other sample.
      if (k % 2 === 0) {
        q.box(
          [at(a, side * a0, H), at(b, side * b0, H), at(b, side * (b0 + 0.8), H), at(a, side * (a0 + 0.8), H)],
          [at(a, side * a0, H + 1.4), at(b, side * b0, H + 1.4), at(b, side * (b0 + 0.8), H + 1.4), at(a, side * (a0 + 0.8), H + 1.4)],
          '#bea676',
        );
      }
      if (k % 25 === 12) {
        const p = at(a, side * (a0 + T / 2));
        const tower = new THREE.CylinderGeometry(4, 4.6, H + 4, 10);
        const m = new THREE.Mesh(tower, this.towerMat());
        m.position.set(p[0], p[1] + (H + 4) / 2, p[2]);
        this.group.add(m);
        this.disposables.push(tower);
      }
    }
  }

  private stoneMat: THREE.Material | null = null;
  private towerMat(): THREE.Material {
    if (!this.stoneMat) {
      this.stoneMat = new THREE.MeshLambertMaterial({ color: STONE, flatShading: true });
      this.disposables.push(this.stoneMat);
    }
    return this.stoneMat;
  }

  /** Tall buildings both sides of the track (the Las Vegas Strip). */
  private addStrip(from: number, to: number, gap: number): void {
    for (const i of this.range(from, to, 20)) {
      const s = this.ss[i];
      for (const side of [-1, 1]) {
        const w = 25 + this.rnd() * 30;
        const off = this.wall(s, side) + gap + w / 2 + this.rnd() * 40;
        const p = at(s, side * off);
        this.building(p[0], p[2], w, 20 + this.rnd() * 25, 50 + this.rnd() * 110, Math.atan2(s.ty, s.tx));
      }
    }
  }

  /**
   * Tall city buildings: in a ring outside the circuit, or (`dir`) a downtown that way, beyond the
   * furthest bit of track on that side, tallest in the middle.
   */
  private addCity(dir: Compass | null): void {
    let cx = 0, cy = 0;
    for (const s of this.ss) {
      cx += s.x / this.n;
      cy += s.y / this.n;
    }
    if (dir) {
      const [dx, dy] = COMPASS_DIR[dir];
      let edge = 0;
      for (const s of this.ss) edge = Math.max(edge, (s.x - cx) * dx + (s.y - cy) * dy);
      for (let k = 0; k < 120; k++) {
        const along = edge + 120 + this.rnd() * 520;
        const across = (this.rnd() + this.rnd() - 1) * 520;
        const core = Math.max(0, 1 - Math.hypot(along - edge - 380, across) / 520);
        this.building(cx + dx * along - dy * across, cy + dy * along + dx * across, 20 + this.rnd() * 35, 20 + this.rnd() * 35, 30 + this.rnd() * (40 + 170 * core), Math.atan2(dy, dx));
      }
      return;
    }
    let reach = 0;
    for (const s of this.ss) reach = Math.max(reach, Math.hypot(s.x - cx, s.y - cy));
    for (let k = 0; k < 110; k++) {
      const a = this.rnd() * Math.PI * 2;
      const r = reach + 150 + this.rnd() * 450;
      this.building(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 20 + this.rnd() * 35, 20 + this.rnd() * 35, 40 + this.rnd() * 160, a);
    }
  }

  /**
   * A real downtown where it really is (`x`, `y` from its latitude and longitude, see
   * scripts/geo-landmark.ts), tallest in the middle. Real skylines show through the haze from
   * well past the fog, so these towers aren't fogged but tinted towards the sky the further off
   * they stand. Pulled in along its bearing to stay inside the camera's reach.
   */
  private addDowntown(d: { x: number; y: number; size: number; tall?: number }): void {
    const tall = d.tall ?? 220;
    let cx = 0, cy = 0;
    for (const s of this.ss) {
      cx += s.x / this.n;
      cy += s.y / this.n;
    }
    const dist = Math.hypot(d.x - cx, d.y - cy);
    const k = dist > 1900 ? 1900 / dist : 1;
    const x0 = cx + (d.x - cx) * k, y0 = cy + (d.y - cy) * k;
    for (let i = 0; i < 150; i++) {
      const a = this.rnd() * Math.PI * 2;
      const r = Math.sqrt(this.rnd()) * d.size;
      const core = 1 - r / d.size;
      this.building(x0 + Math.cos(a) * r, y0 + Math.sin(a) * r, 18 + this.rnd() * 30, 18 + this.rnd() * 30, 20 + this.rnd() * (tall * 0.15 + tall * 0.8 * core * core), this.rnd() < 0.7 ? 0 : this.rnd() * 3, true);
    }
  }

  private building(x: number, y: number, w: number, d: number, h: number, angle: number, far = false): void {
    if (!this.clear(x, y, Math.max(w, d) / 2 + 4) || this.blocked(x, y, Math.max(w, d) / 2)) return;
    this.buildings.push({ x, y, w, d, h, angle, far });
    this.circles.push({ x, y, r: Math.max(w, d) * 0.6 });
  }

  /** All buildings as one instanced mesh with windows (lit at night); a real downtown's as another, hazy. */
  private addBuildings(): void {
    if (this.buildings.length === 0) return;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const tex = windowsTexture();
    this.disposables.push(geo, tex);
    let cx = 0, cy = 0;
    for (const s of this.ss) {
      cx += s.x / this.n;
      cy += s.y / this.n;
    }
    const sky = new THREE.Color(this.look.skyHorizon);
    for (const far of [false, true]) {
      const list = this.buildings.filter((b) => !!b.far === far);
      if (list.length === 0) continue;
      const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: this.look.night ? 0.9 : 0.05, fog: !far });
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const c = new THREE.Color();
      list.forEach((b, k) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -b.angle);
        m.compose(new THREE.Vector3(b.x, this.terrain.heightAt(b.x, b.y) - 2, b.y), q, new THREE.Vector3(b.w, b.h + 2, b.d));
        mesh.setMatrixAt(k, m);
        c.set(BUILDING_TINTS[k % BUILDING_TINTS.length]);
        // Aerial haze: the further from the circuit, the more the colour of the sky.
        if (far) c.lerp(sky, Math.min(0.75, 0.25 + Math.hypot(b.x - cx, b.y - cy) / 4000));
        mesh.setColorAt(k, c);
      });
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.disposables.push(mat);
    }
  }

  /** Words painted on the wall facing the track (the Wall of Champions). */
  private addSign(f: number, side: number, text: string): void {
    const s = this.sample(f);
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, 1024, 64);
    ctx.fillStyle = '#1d3f8f';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 512, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(36, 0.9);
    const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat);
    const p = at(s, side * (this.wall(s, side) - 0.04), 0.55);
    m.position.set(p[0], p[1], p[2]);
    m.rotation.y = Math.atan2(-side * s.nx, -side * s.ny);
    this.group.add(m);
    this.disposables.push(tex, geo, mat);
  }

  /** Small words painted on the wall itself: a see-through strip that follows the wall's curve. */
  private addWallText(f: number, side: number, text: string): void {
    const LOW = 0.2;
    const HIGH = 0.95;
    const REACH = 3; // Samples either side of `at`.
    const PX_PER_M = 64 / (HIGH - LOW);
    const i0 = this.index(f);
    const rows: [number, number, number][] = [];
    for (let k = -REACH; k <= REACH; k++) {
      const s = this.ss[(i0 + k + this.n) % this.n];
      rows.push(at(s, side * (this.wall(s, side) - 0.05)));
    }
    const dist = [0];
    for (let k = 1; k < rows.length; k++) {
      dist.push(dist[k - 1] + Math.hypot(rows[k][0] - rows[k - 1][0], rows[k][2] - rows[k - 1][2]));
    }
    const length = dist[dist.length - 1];
    const c = document.createElement('canvas');
    c.width = Math.ceil(length * PX_PER_M);
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#20242c';
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, c.width / 2, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const pos: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    rows.forEach((p, k) => {
      // Seen from the track, a wall on the right reads against the driving direction.
      const u = side > 0 ? 1 - dist[k] / length : dist[k] / length;
      pos.push(p[0], p[1] + LOW, p[2], p[0], p[1] + HIGH, p[2]);
      uv.push(u, 0, u, 1);
      if (k > 0) {
        const o = k * 2;
        index.push(o - 2, o, o - 1, o, o + 1, o - 1);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.group.add(new THREE.Mesh(geo, mat));
    this.disposables.push(tex, geo, mat);
  }

  /** A big snowy mountain on the horizon (Mount Fuji), beyond the fog. */
  private addMountain(dir: Compass): void {
    const [dx, dy] = COMPASS_DIR[dir];
    let cx = 0, cy = 0;
    for (const s of this.ss) {
      cx += s.x / this.n;
      cy += s.y / this.n;
    }
    // Inside the camera's far plane (2600 m), so the snowy top isn't cut off.
    const dist = 2100;
    const h = 560;
    const body = new THREE.ConeGeometry(1050, h, 12);
    const cap = new THREE.ConeGeometry(1050 * 0.28, h * 0.28, 12);
    const fogless = (color: string) => new THREE.MeshBasicMaterial({ color, fog: false });
    const bodyMat = fogless(this.look.night ? '#1d2433' : '#6d7f97');
    const capMat = fogless(this.look.night ? '#9aa3b5' : '#f4f6f8');
    const m = new THREE.Mesh(body, bodyMat);
    m.position.set(cx + dx * dist, this.terrain.base + h / 2 - 40, cy + dy * dist);
    const top = new THREE.Mesh(cap, capMat);
    top.position.set(cx + dx * dist, this.terrain.base + h - 40 - (h * 0.28) / 2 + 2, cy + dy * dist);
    m.frustumCulled = top.frustumCulled = false;
    this.group.add(m, top);
    this.disposables.push(body, cap, bodyMat, capMat);
  }

  /** Concrete pillars holding up the crossover bridge, clear of the road underneath. */
  private addBridgePillars(): void {
    for (let i = 0; i < this.n; i += 4) {
      const s = this.ss[i];
      if (!s.deck) continue;
      const h = s.z - 1;
      for (const side of [-1, 1]) {
        const p = at(s, side * (this.wall(s, side) - 0.5));
        // Not on the lower road.
        const hit = this.track.query(p[0], p[2]);
        if (hit && Math.abs(hit.index - i) > 30 && Math.abs(hit.d) < hit.sample.halfWidth + 3) continue;
        const q = this.solid;
        const b = (x: number, z: number, y: number): [number, number, number] => [p[0] + x, y, p[2] + z];
        const g = this.terrain.heightAt(p[0], p[2]) - 0.5;
        q.box([b(-0.7, -0.7, g), b(0.7, -0.7, g), b(0.7, 0.7, g), b(-0.7, 0.7, g)], [b(-0.7, -0.7, h), b(0.7, -0.7, h), b(0.7, 0.7, h), b(-0.7, 0.7, h)], '#a9adb2');
      }
    }
  }

  /** Night races: floodlight masts along the track. */
  private addFloodlights(): void {
    const spots: [number, number][] = [];
    for (let i = 0; i < this.n; i += 25) {
      const s = this.ss[i];
      const side = (i / 25) % 2 === 0 ? 1 : -1;
      const p = at(s, side * (this.wall(s, side) + 4));
      if (this.clear(p[0], p[2], 2.5)) spots.push([p[0], p[2]]);
    }
    if (spots.length === 0) return;
    const mast = new THREE.CylinderGeometry(0.25, 0.35, 18, 5);
    mast.translate(0, 9, 0);
    const head = new THREE.BoxGeometry(3, 1.2, 3);
    head.translate(0, 18.4, 0);
    const mastMat = new THREE.MeshLambertMaterial({ color: '#555b63' });
    const headMat = new THREE.MeshBasicMaterial({ color: '#fff4d6' });
    const masts = new THREE.InstancedMesh(mast, mastMat, spots.length);
    const heads = new THREE.InstancedMesh(head, headMat, spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([x, y], k) => {
      m.makeTranslation(x, this.terrain.heightAt(x, y), y);
      masts.setMatrixAt(k, m);
      heads.setMatrixAt(k, m);
    });
    masts.computeBoundingSphere();
    heads.computeBoundingSphere();
    this.group.add(masts, heads);
    this.disposables.push(mast, head, mastMat, headMat);
  }
}
