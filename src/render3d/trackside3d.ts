import * as THREE from 'three';
import type { Track, TrackSample } from '../track/track';
import { PIT_WALL_OFFSET } from '../track/track';
import { at, QuadBuilder, wallShown } from './trackMesh';

/**
 * What makes the outside of every circuit look like a real F1 venue: advertising hoardings along
 * the walls (lit at night), catch fences in front of the grandstands and above the pit wall, sponsor
 * footbridges over the straights, TV camera towers, the paddock behind the garages with the race
 * control tower and motorhomes, big screens and car parks. Built once per track; plain shapes go
 * into the scenery's own merged mesh (no extra draw calls), and the textured parts are one mesh
 * each: hoardings, fences, screens, parked cars. Only looks: the physics never sees any of it.
 * Brands are made up.
 */

type V3 = [number, number, number];

const BRANDS: { text: string; bg: string; fg: string; accent?: string; italic?: boolean }[] = [
  { text: 'VELOCITA', bg: '#d0101c', fg: '#ffffff', italic: true },
  { text: 'APEX OIL', bg: '#101820', fg: '#ffd400', accent: '#ffd400' },
  { text: 'NORDWIND', bg: '#1d4fa8', fg: '#ffffff' },
  { text: 'TURBO-X', bg: '#f2f2f2', fg: '#d0101c', italic: true },
  { text: 'SLIPSTREAM', bg: '#0b0b0d', fg: '#3ee07a' },
  { text: 'KERBSTONE', bg: '#ff7a00', fg: '#111111' },
  { text: 'HELIX', bg: '#6b2bd6', fg: '#ffffff', italic: true },
  { text: 'QUANTA', bg: '#e8e8e8', fg: '#1d4fa8' },
  { text: 'REDLINE', bg: '#111111', fg: '#ff2d2d', accent: '#ff2d2d', italic: true },
  { text: 'AZURE AIR', bg: '#1fa4e0', fg: '#ffffff' },
  { text: 'GRIDLOCK', bg: '#ffd400', fg: '#111111' },
  { text: 'PITLANE', bg: '#00704a', fg: '#ffffff' },
  { text: 'CHRONO', bg: '#14233c', fg: '#c9a548', accent: '#c9a548' },
  { text: 'VOLTRA', bg: '#00c2b8', fg: '#0b1a1a', italic: true },
  { text: 'SUMMIT', bg: '#b3001e', fg: '#ffffff' },
  { text: 'F1 TOP-DOWN', bg: '#e10600', fg: '#ffffff', italic: true },
];
const ATLAS_COLS = 4;
const ATLAS_ROWS = 4;
/** Hoarding panels along the walls (m), and how high on the wall. */
const PANEL = 14;
const AD_LOW = 0.18;
const AD_HIGH = 1.0;
const FENCE_TOP = 4.6;
const MOTORHOME_COLORS = ['#c8102e', '#1b3c8f', '#ff8000', '#00a19b', '#229971', '#e8e8e8', '#0067ff', '#b6babd', '#64c4ff', '#900000'];
const PARKED = ['#e8e8e8', '#202226', '#8a8f96', '#b01e1e', '#1d4fa8', '#f2f2f2', '#3b3f46', '#c4b089', '#2d6b3a'];

function adAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  BRANDS.forEach((b, k) => {
    const x = (k % ATLAS_COLS) * 256;
    const y = Math.floor(k / ATLAS_COLS) * 64;
    ctx.fillStyle = b.bg;
    ctx.fillRect(x, y, 256, 64);
    if (b.accent) {
      ctx.fillStyle = b.accent;
      ctx.fillRect(x, y + 54, 256, 6);
    }
    // A simple mark before the name.
    ctx.fillStyle = b.fg;
    ctx.beginPath();
    ctx.moveTo(x + 14, y + 46);
    ctx.lineTo(x + 34, y + 16);
    ctx.lineTo(x + 46, y + 16);
    ctx.lineTo(x + 26, y + 46);
    ctx.fill();
    ctx.font = `${b.italic ? 'italic ' : ''}900 34px system-ui, Arial, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const w = Math.min(190, ctx.measureText(b.text).width);
    ctx.save();
    ctx.translate(x + 148, y + 33);
    ctx.scale(w / Math.max(1, ctx.measureText(b.text).width), 1);
    ctx.fillText(b.text, 0, 0);
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Diamond wire mesh, see-through between the wires. */
function fenceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#c9ced3';
  ctx.lineWidth = 2;
  for (let k = -64; k <= 64; k += 16) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k + 64, 64);
    ctx.moveTo(k + 64, 0);
    ctx.lineTo(k, 64);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** The big screens: a live timing page in made-up team colours. */
function screenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 256, 144);
  g.addColorStop(0, '#0d1b3a');
  g.addColorStop(1, '#1d0b2e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 144);
  ctx.fillStyle = '#e10600';
  ctx.fillRect(0, 0, 256, 22);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 15px system-ui, Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('LIVE  ·  RACE', 10, 11);
  const teams = ['#c8102e', '#1b3c8f', '#ff8000', '#00a19b', '#229971', '#64c4ff'];
  const codes = ['ACE', 'BOL', 'CRU', 'DAV', 'ESP', 'FOX'];
  teams.forEach((t, k) => {
    const y = 30 + k * 18;
    ctx.fillStyle = k % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.1)';
    ctx.fillRect(6, y, 244, 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px system-ui, Arial, sans-serif';
    ctx.fillText(String(k + 1), 12, y + 8);
    ctx.fillStyle = t;
    ctx.fillRect(28, y + 2, 4, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(codes[k], 38, y + 8);
    ctx.fillStyle = '#ffd400';
    ctx.textAlign = 'right';
    ctx.fillText(k === 0 ? 'LEADER' : `+${(k * 1.7 + 0.4).toFixed(1)}`, 244, y + 8);
    ctx.textAlign = 'left';
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Textured quads with their own texture coordinates (one draw call per builder). */
class TexQuads {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly norm: number[] = [];

  quad(a: V3, b: V3, c: V3, d: V3, uv: [number, number, number, number]): void {
    const [u0, v0, u1, v1] = uv;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    // a (u0,v0) b (u1,v0) c (u1,v1) d (u0,v1)
    const pts: [V3, number, number][] = [
      [a, u0, v0], [b, u1, v0], [c, u1, v1],
      [a, u0, v0], [c, u1, v1], [d, u0, v1],
    ];
    for (const [p, u, v] of pts) {
      this.pos.push(p[0], p[1], p[2]);
      this.uv.push(u, v);
      this.norm.push(nx, ny, nz);
    }
  }

  get empty(): boolean {
    return this.pos.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function tile(k: number, from = 0, to = 1): [number, number, number, number] {
  const i = ((k % BRANDS.length) + BRANDS.length) % BRANDS.length;
  const u = (i % ATLAS_COLS) / ATLAS_COLS;
  const v = 1 - (Math.floor(i / ATLAS_COLS) + 1) / ATLAS_ROWS;
  return [u + (from / ATLAS_COLS), v + 0.004, u + (to / ATLAS_COLS), v + 1 / ATLAS_ROWS - 0.004];
}

export interface TracksideContext {
  track: Track;
  solid: QuadBuilder;
  rnd: () => number;
  night: boolean;
  /** Clear of every part of the track's walls (and landmarks) by `margin`. */
  clear: (x: number, y: number, margin: number) => boolean;
  groundAt: (x: number, y: number) => number;
  /** Samples (and side) with a grandstand behind the wall: they get a catch fence. */
  stands: { i: number; side: 1 | -1 }[];
}

export class Trackside3d {
  readonly group = new THREE.Group();
  private readonly ss: TrackSample[];
  private readonly n: number;
  private readonly ads = new TexQuads();
  private readonly fence = new TexQuads();
  private readonly screens = new TexQuads();
  private readonly parked: { x: number; y: number; z: number; angle: number; color: string }[] = [];
  private readonly disposables: { dispose(): void }[] = [];
  /** Footprints trees must keep out of. */
  private readonly circles: { x: number; y: number; r: number }[] = [];
  /** Lap distances kept free of a second bridge. */
  private bridges: number[] = [];

  constructor(private readonly c: TracksideContext) {
    this.ss = c.track.samples;
    this.n = this.ss.length;
    this.addHoardings();
    this.addFences();
    this.addPitWallFence();
    this.addBridges();
    this.addCameraTowers();
    this.addPaddock();
    this.addScreens();
    this.addCarParks();
    this.buildMeshes();
  }

  /** Inside something built here (trees keep out). */
  blocked(x: number, y: number, margin: number): boolean {
    for (const c of this.circles) if ((x - c.x) ** 2 + (y - c.y) ** 2 < (c.r + margin) ** 2) return true;
    return false;
  }

  private ok(x: number, y: number, margin: number): boolean {
    return this.c.clear(x, y, margin) && !this.blocked(x, y, margin);
  }

  private keep(p: V3, r: number): void {
    this.circles.push({ x: p[0], y: p[2], r });
  }

  private sample(i: number): TrackSample {
    return this.ss[((i % this.n) + this.n) % this.n];
  }

  /** Whether the wall between two samples is really there (`wallShown`). */
  private real(a: TrackSample, b: TrackSample, side: number): boolean {
    return wallShown(this.c.track, a, side) && wallShown(this.c.track, b, side);
  }

  private wall(s: TrackSample, side: number): number {
    return side > 0 ? s.wallR : s.wallL;
  }

  private onPitSide(s: TrackSample, side: number): boolean {
    return this.c.track.onPitSide(s, side) || (s.pit && (this.c.track.pit?.side ?? 0) === side);
  }

  /** Sponsor panels on the face of the walls, each brand a 14 m panel, reading right way round. */
  private addHoardings(): void {
    const per = Math.round(PANEL / 2);
    for (const side of [1, -1] as const) {
      for (let i = 0; i < this.n; i += per) {
        // Brand per panel, so both sides of a straight differ.
        const brand = Math.floor(this.c.rnd() * BRANDS.length);
        for (let j = 0; j < per; j++) {
          const a = this.sample(i + j);
          const b = this.sample(i + j + 1);
          if (this.onPitSide(a, side) || this.onPitSide(b, side) || a.deck || !this.real(a, b, side)) continue;
          const wa = this.wall(a, side) - 0.04;
          const wb = this.wall(b, side) - 0.04;
          // A viewer facing the right wall has the lap going right to left.
          const f0 = j / per;
          const f1 = (j + 1) / per;
          const uv = side > 0 ? tile(brand, 1 - f0, 1 - f1) : tile(brand, f0, f1);
          this.ads.quad(at(a, side * wa, AD_LOW), at(b, side * wb, AD_LOW), at(b, side * wb, AD_HIGH), at(a, side * wa, AD_HIGH), uv);
        }
      }
    }
  }

  /** Catch fence on top of the wall in front of every grandstand, and round gravel traps. */
  private addFences(): void {
    const marked = new Set<string>();
    for (const { i, side } of this.c.stands) marked.add(`${i}:${side}`);
    // Outside of fast corners with gravel: debris fences.
    for (let i = 0; i < this.n; i++) {
      const s = this.ss[i];
      for (const side of [1, -1] as const) {
        const surf = side > 0 ? s.surfR : s.surfL;
        const outside = s.curvature * side < 0 && Math.abs(s.curvature) > 1 / 300;
        if (surf === 'gravel' && outside && !s.deck) marked.add(`${i}:${side}`);
      }
    }
    for (const key of marked) {
      const [is, ss] = key.split(':');
      const i = Number(is);
      const side = Number(ss) as 1 | -1;
      const a = this.sample(i);
      const b = this.sample(i + 1);
      if (this.onPitSide(a, side) || !this.real(a, b, side)) continue;
      const wa = this.wall(a, side) + 0.25;
      const wb = this.wall(b, side) + 0.25;
      this.fence.quad(at(a, side * wa, 1.1), at(b, side * wb, 1.1), at(b, side * wb, FENCE_TOP), at(a, side * wa, FENCE_TOP), [a.s / 2, 0, (a.s + 2) / 2, (FENCE_TOP - 1.1) / 2]);
      // A post every 8 m, leaning in a little at the top.
      if (i % 4 === 0) this.post(a, side * wa, 1.1, FENCE_TOP, side * -0.5);
    }
  }

  private post(s: TrackSample, off: number, h0: number, h1: number, lean = 0): void {
    const w = 0.08;
    this.c.solid.box(
      [at(s, off - w, h0, -w), at(s, off - w, h0, w), at(s, off + w, h0, w), at(s, off + w, h0, -w)],
      [at(s, off - w + lean, h1, -w), at(s, off - w + lean, h1, w), at(s, off + w + lean, h1, w), at(s, off + w + lean, h1, -w)],
      '#5b6168',
    );
  }

  /** Fence over the pit wall, as on every F1 pit straight. */
  private addPitWallFence(): void {
    const pit = this.c.track.pit;
    if (!pit) return;
    const side = pit.side;
    for (let i = 0; i < this.n; i++) {
      const a = this.ss[i];
      const b = this.sample(i + 1);
      if (!a.pitWall || !b.pitWall) continue;
      const oa = side * (a.halfWidth + PIT_WALL_OFFSET);
      const ob = side * (b.halfWidth + PIT_WALL_OFFSET);
      this.fence.quad(at(a, oa, 1.2), at(b, ob, 1.2), at(b, ob, 3.8), at(a, oa, 3.8), [a.s / 2, 0, (a.s + 2) / 2, 2.6 / 2]);
      if (i % 4 === 0) this.post(a, oa, 1.2, 3.8);
    }
  }

  /** Sponsor footbridges over long straights: one or two a lap, clear of the start and pits. */
  private addBridges(): void {
    const track = this.c.track;
    const want = track.length > 4500 ? 2 : 1;
    const straight = (i: number) => {
      for (let k = -15; k <= 15; k++) {
        const s = this.sample(i + k);
        if (Math.abs(s.curvature) > 1 / 400 || s.deck || s.pitWidth > 0 || s.pitWall) return false;
      }
      return true;
    };
    for (let i = 0; i < this.n && this.bridges.length < want; i += 5) {
      const s = this.ss[i];
      if (s.s < 200 || track.length - s.s < 150) continue;
      if (this.bridges.some((d) => Math.abs(d - s.s) < track.length / (want + 1))) continue;
      if (!straight(i)) continue;
      // Lands a little past the middle of the straight: find where it ends.
      let end = i;
      while (straight(end + 5) && end - i < 400) end += 5;
      if (end - i < 30) {
        i = end;
        continue;
      }
      const at0 = this.sample(Math.floor((i + end) / 2));
      if (this.bridge(at0)) this.bridges.push(at0.s);
      i = end;
    }
  }

  private bridge(s: TrackSample): boolean {
    const L = s.wallL + 3.5;
    const R = s.wallR + 3.5;
    for (const o of [-L - 2, R + 2]) {
      const p = at(s, o);
      if (!this.ok(p[0], p[2], 1.5)) return false;
    }
    const q = this.c.solid;
    const box = (o0: number, o1: number, a0: number, a1: number, h0: number, h1: number, color: string) =>
      q.box(
        [at(s, o0, h0, a0), at(s, o0, h0, a1), at(s, o1, h0, a1), at(s, o1, h0, a0)],
        [at(s, o0, h1, a0), at(s, o0, h1, a1), at(s, o1, h1, a1), at(s, o1, h1, a0)],
        color,
      );
    this.keep(at(s, -L - 2), 4);
    this.keep(at(s, R + 2), 4);
    const low = 6.6;
    // Stair towers either side, down to the ground, and the deck between them.
    box(-L - 4, -L, -2, 2, -4, low + 1.5, '#d9dde1');
    box(R, R + 4, -2, 2, -4, low + 1.5, '#d9dde1');
    box(-L - 4.2, -L + 0.2, -2.2, 2.2, low + 1.5, low + 1.8, '#3a3d42');
    box(R - 0.2, R + 4.2, -2.2, 2.2, low + 1.5, low + 1.8, '#3a3d42');
    box(-L, R, -1.6, 1.6, low, low + 0.35, '#8d939a');
    box(-L, R, -1.6, 1.6, low + 2.6, low + 2.8, '#3a3d42');
    for (const a of [-1.55, 1.45]) for (let o = -L; o <= R; o += 4) box(o, o + 0.12, a, a + 0.1, low + 0.35, low + 2.6, '#3a3d42');
    // Banners on both faces, the brand repeated across the span.
    const brand = Math.floor(this.c.rnd() * BRANDS.length);
    for (const face of [-1, 1] as const) {
      const a = face * 1.62;
      for (let o = -L; o < R; o += 4) {
        const o1 = Math.min(R, o + 4);
        const part = (o1 - o) / 4;
        const uv = face < 0 ? tile(brand, 0, part) : tile(brand, 1, 1 - part);
        this.ads.quad(at(s, o, low + 0.4, a), at(s, o1, low + 0.4, a), at(s, o1, low + 1.4, a), at(s, o, low + 1.4, a), uv);
      }
    }
    return true;
  }

  /** TV camera platforms on scaffolding round the outside of corners. */
  private addCameraTowers(): void {
    let last = -1e9;
    for (let i = 0; i < this.n; i++) {
      const s = this.ss[i];
      if (Math.abs(s.curvature) < 1 / 70 || s.s - last < 450) continue;
      const side = (s.curvature > 0 ? -1 : 1) as 1 | -1;
      if (this.onPitSide(s, side)) continue;
      const off = side * (this.wall(s, side) + 5);
      const p = at(s, off);
      if (!this.ok(p[0], p[2], 3)) continue;
      last = s.s;
      this.keep(p, 3);
      const g = this.c.groundAt(p[0], p[2]) - s.z;
      const q = this.c.solid;
      const box = (o0: number, o1: number, a0: number, a1: number, h0: number, h1: number, color: string) =>
        q.box(
          [at(s, off + o0, h0, a0), at(s, off + o0, h0, a1), at(s, off + o1, h0, a1), at(s, off + o1, h0, a0)],
          [at(s, off + o0, h1, a0), at(s, off + o0, h1, a1), at(s, off + o1, h1, a1), at(s, off + o1, h1, a0)],
          color,
        );
      const top = g + 5.5;
      for (const x of [-0.9, 0.8]) for (const z of [-0.9, 0.8]) box(x, x + 0.1, z, z + 0.1, g, top, '#9aa1a8');
      for (let h = g + 1.4; h < top; h += 1.4) box(-0.9, 0.9, -0.9, 0.9, h, h + 0.06, '#9aa1a8');
      box(-1.1, 1.1, -1.1, 1.1, top, top + 0.15, '#4a4f55');
      // The camera on its tripod, pointing at the track, and the operator beside it.
      box(-0.15, 0.15, -0.15, 0.15, top + 0.15, top + 1.1, '#2a2d31');
      box(-side * 0.6 - 0.25, -side * 0.6 + 0.35, -0.2, 0.2, top + 1.1, top + 1.45, '#1b1d20');
      box(0.3, 0.75, 0.3, 0.7, top + 0.15, top + 1.3, '#f08a00');
      box(0.38, 0.67, 0.38, 0.62, top + 1.3, top + 1.62, '#d9a37e');
    }
  }

  /** Behind the garages: the race control tower by the start, and the teams' motorhomes. */
  private addPaddock(): void {
    const pit = this.c.track.pit;
    if (!pit) return;
    const side = pit.side;
    const q = this.c.solid;
    const start = Math.floor(pit.wallStart / 2);
    const len = Math.floor(this.c.track.forwardDistance(pit.wallStart, pit.wallEnd) / 2);
    const box = (s: TrackSample, o0: number, o1: number, a0: number, a1: number, h0: number, h1: number, color: string) =>
      q.box(
        [at(s, side * o0, h0, a0), at(s, side * o0, h0, a1), at(s, side * o1, h0, a1), at(s, side * o1, h0, a0)],
        [at(s, side * o0, h1, a0), at(s, side * o0, h1, a1), at(s, side * o1, h1, a1), at(s, side * o1, h1, a0)],
        color,
      );
    // Race control: a tall tower with a glass band, just past the garages near the line.
    const tower = this.sample(start + Math.min(len - 1, Math.floor(len * 0.5)));
    const tw = this.wall(tower, side) + 1.5 + 14 + 3;
    const tp = at(tower, side * (tw + 5));
    if (this.ok(tp[0], tp[2], 6)) {
      this.keep(tp, 10);
      box(tower, tw, tw + 10, -5, 5, -2, 16, '#d6dade');
      box(tower, tw - 0.1, tw + 10.1, -5.1, 5.1, 12, 15, this.c.night ? '#7fc4ff' : '#24394f');
      box(tower, tw - 2, tw + 12, -7, 7, 16, 16.8, '#3a3d42');
      box(tower, tw + 4, tw + 4.3, -0.15, 0.15, 16.8, 22, '#9aa1a8');
    }
    // Motorhomes: two rows behind the garages, in team colours with dark glass.
    let k = 0;
    for (let j = 6; j < len - 6; j += 11) {
      const s = this.sample(start + j);
      const base = this.wall(s, side) + 1.5 + 14 + 6;
      for (const row of [0, 1]) {
        const o0 = base + row * 22;
        const p0 = at(s, side * o0);
        const p1 = at(s, side * (o0 + 16));
        if (!this.ok(p0[0], p0[2], 2) || !this.ok(p1[0], p1[2], 2)) continue;
        if (Math.abs(p0[0] - tp[0]) + Math.abs(p0[2] - tp[2]) < 22) continue;
        const color = MOTORHOME_COLORS[k++ % MOTORHOME_COLORS.length];
        this.keep(at(s, side * (o0 + 8)), 10);
        box(s, o0, o0 + 16, -3.5, 3.5, -2, 3.4, color);
        box(s, o0 - 0.05, o0 + 16.05, -3.55, 3.55, 1.4, 2.6, this.c.night ? '#ffd9a0' : '#1d2328');
        box(s, o0 + 1, o0 + 15, -3.2, 3.2, 3.4, 6.6, color);
        box(s, o0 + 0.95, o0 + 15.05, -3.25, 3.25, 4.4, 5.8, this.c.night ? '#ffd9a0' : '#1d2328');
        box(s, o0, o0 + 16, -4, 4, 6.6, 6.9, '#e8eaec');
      }
    }
  }

  /** Big screens facing the drivers before the first braking zone and on the longest straight. */
  private addScreens(): void {
    const spots: number[] = [];
    const lead = this.sample(Math.floor(160 / 2));
    spots.push(lead.s);
    for (const d of this.bridges) spots.push((d + 120) % this.c.track.length);
    for (const d of spots) {
      const s = this.sample(Math.floor(d / 2));
      const side = (this.c.track.pit ? -this.c.track.pit.side : 1) as 1 | -1;
      for (const k of [0, 1, 2]) {
        const off = side * (this.wall(s, side) + 8 + k * 6);
        const p = at(s, off);
        if (!this.ok(p[0], p[2], 4)) continue;
        this.keep(p, 6);
        const g = this.c.groundAt(p[0], p[2]) - s.z;
        const q = this.c.solid;
        // Two legs and a dark frame; the picture is turned half towards the oncoming cars.
        const w = 5;
        const turn = 0.6;
        const corner = (x: number, h: number): V3 => at(s, off + x * Math.cos(turn) * side, h, -x * Math.sin(turn));
        for (const x of [-w * 0.6, w * 0.6]) {
          const c0 = corner(x, g);
          const c1 = corner(x, g + 6);
          q.box(
            [[c0[0] - 0.2, c0[1], c0[2] - 0.2], [c0[0] - 0.2, c0[1], c0[2] + 0.2], [c0[0] + 0.2, c0[1], c0[2] + 0.2], [c0[0] + 0.2, c0[1], c0[2] - 0.2]],
            [[c1[0] - 0.2, c1[1], c1[2] - 0.2], [c1[0] - 0.2, c1[1], c1[2] + 0.2], [c1[0] + 0.2, c1[1], c1[2] + 0.2], [c1[0] + 0.2, c1[1], c1[2] - 0.2]],
            '#2a2d31',
          );
        }
        q.quad(corner(-w - 0.3, g + 5.7), corner(w + 0.3, g + 5.7), corner(w + 0.3, g + 12.3), corner(-w - 0.3, g + 12.3), '#15171a');
        // Lit picture, facing back down the road (towards the drivers).
        const back = (x: number, h: number): V3 => {
          const p0 = corner(x, h);
          return [p0[0] - s.tx * 0.08, p0[1], p0[2] - s.ty * 0.08];
        };
        const uv: [number, number, number, number] = side > 0 ? [0, 0, 1, 1] : [1, 0, 0, 1];
        this.screens.quad(back(-w, g + 6), back(w, g + 6), back(w, g + 12), back(-w, g + 12), uv);
        break;
      }
    }
  }

  /** Spectators' car parks out in the fields, rows of parked cars. */
  private addCarParks(): void {
    const want = Math.min(4, Math.max(2, Math.round(this.c.track.length / 1500)));
    let made = 0;
    for (let tries = 0; tries < 40 && made < want; tries++) {
      const i = Math.floor(this.c.rnd() * this.n);
      const s = this.ss[i];
      const side = (this.c.rnd() < 0.5 ? 1 : -1) as 1 | -1;
      const dist = this.wall(s, side) + 45 + this.c.rnd() * 60;
      const cx = s.x + s.nx * side * dist;
      const cy = s.y + s.ny * side * dist;
      // 60 x 36 m, its rows along the track.
      const ok = [-30, 0, 30].every((a) => [-18, 0, 18].every((b) => this.ok(cx + s.tx * a + s.nx * b, cy + s.ty * a + s.ny * b, 6)));
      if (!ok) continue;
      made++;
      this.circles.push({ x: cx, y: cy, r: 36 });
      const angle = Math.atan2(s.ty, s.tx);
      const z = this.c.groundAt(cx, cy);
      const corner = (a: number, b: number): V3 => {
        const x = cx + s.tx * a + s.nx * b;
        const y = cy + s.ty * a + s.ny * b;
        return [x, this.c.groundAt(x, y) + 0.08, y];
      };
      this.c.solid.quad(corner(-31, -19), corner(31, -19), corner(31, 19), corner(-31, 19), '#55595e', true);
      for (let row = -15; row <= 15; row += 6) {
        for (let a = -28; a <= 28; a += 2.6) {
          if (this.c.rnd() < 0.22) continue;
          const x = cx + s.tx * a + s.nx * row;
          const y = cy + s.ty * a + s.ny * row;
          this.parked.push({ x, y, z: this.c.groundAt(x, y) || z, angle: angle + Math.PI / 2 + (this.c.rnd() - 0.5) * 0.12, color: PARKED[Math.floor(this.c.rnd() * PARKED.length)] });
        }
      }
    }
  }

  private buildMeshes(): void {
    if (!this.ads.empty) {
      const tex = adAtlas();
      // LED boards glow at night; by day they're lit by the sun like the walls.
      const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: this.c.night ? '#ffffff' : '#000000', emissiveMap: this.c.night ? tex : null, emissiveIntensity: 0.55, side: THREE.DoubleSide });
      const geo = this.ads.build();
      this.group.add(new THREE.Mesh(geo, mat));
      this.disposables.push(tex, mat, geo);
    }
    if (!this.fence.empty) {
      const tex = fenceTexture();
      const mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.35, transparent: false, side: THREE.DoubleSide, color: '#b9c0c7' });
      const geo = this.fence.build();
      this.group.add(new THREE.Mesh(geo, mat));
      this.disposables.push(tex, mat, geo);
    }
    if (!this.screens.empty) {
      const tex = screenTexture();
      const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
      const geo = this.screens.build();
      this.group.add(new THREE.Mesh(geo, mat));
      this.disposables.push(tex, mat, geo);
    }
    if (this.parked.length > 0) {
      // A body and a cabin in one geometry: one draw call for every parked car.
      const body = new THREE.BoxGeometry(4.3, 0.75, 1.8);
      body.translate(0, 0.55, 0);
      const cabin = new THREE.BoxGeometry(2.3, 0.6, 1.6);
      cabin.translate(-0.2, 1.2, 0);
      const geo = mergeBoxes(body, cabin);
      body.dispose();
      cabin.dispose();
      const mat = new THREE.MeshLambertMaterial();
      const mesh = new THREE.InstancedMesh(geo, mat, this.parked.length);
      const m = new THREE.Matrix4();
      const col = new THREE.Color();
      this.parked.forEach((p, k) => {
        m.makeRotationY(-p.angle).setPosition(p.x, p.z, p.y);
        mesh.setMatrixAt(k, m);
        mesh.setColorAt(k, col.set(p.color));
      });
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.disposables.push(geo, mat);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

function mergeBoxes(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const parts = [a.toNonIndexed(), b.toNonIndexed()];
  const pos: number[] = [];
  const norm: number[] = [];
  for (const p of parts) {
    pos.push(...(p.getAttribute('position').array as Float32Array));
    norm.push(...(p.getAttribute('normal').array as Float32Array));
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  return g;
}
