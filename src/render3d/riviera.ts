import * as THREE from 'three';
import type { TrackSample } from '../track/track';
import { at, QuadBuilder } from './trackMesh';

/**
 * Street-circuit landmarks with a Riviera feel (Monaco), all placed by share of the lap from the
 * track file: apartment blocks with balconies right behind the barriers (`facades`), the Casino with
 * its gardens and fountain (`casino`), a rock with an old town and a palace on top (`rock`), a
 * harbour-side swimming pool (`pool`) and palm trees (`palms`). Plain shapes go into the landmarks'
 * merged mesh; the facades and palms are instanced (one draw call each, three for palms).
 * Only looks: the physics never sees any of it.
 */

type V3 = [number, number, number];

export interface RivieraKit {
  ss: TrackSample[];
  solid: QuadBuilder;
  rnd: () => number;
  night: boolean;
  wall(s: TrackSample, side: number): number;
  /** Clear of every part of the track's walls by `margin`. */
  clear(x: number, y: number, margin: number): boolean;
  /** In water or another landmark. */
  blocked(x: number, y: number, margin: number): boolean;
  /** Sample indices from lap share `from` to `to`. */
  range(from: number, to: number, step?: number): number[];
  sample(f: number): TrackSample;
  /** A spot `gap` m past the wall, clear of the whole track by radius r. */
  spot(s: TrackSample, side: number, gap: number, r: number): V3 | null;
  groundAt(x: number, y: number): number;
  keep(x: number, y: number, r: number): void;
  add(obj: THREE.Object3D, ...disposables: { dispose(): void }[]): void;
  /** Places on the pit side or by the pit lane (garages go there). */
  pitSide(s: TrackSample, side: number): boolean;
}

const PASTELS = ['#f3e3c3', '#f0d1b0', '#e8c39e', '#f5e6a8', '#e9d8c8', '#f2c9b8', '#dfe3d0', '#fff4e0', '#e6b98f', '#f1d7d0', '#e4d4b4'];
const ROCK = ['#8b8170', '#7a7062', '#9a8f7c', '#857b69'];
const DOWNTOWN = ['#a65e46', '#8f4a3a', '#b9a68c', '#9aa0a6', '#c7c2b8', '#7d8590', '#b07a55', '#d2c7b0', '#6e7a86'];
const COPPER = '#6fa58f';
const CREAM = '#ecdcb5';

/** A facade: shuttered windows, balconies with people, shops with awnings at the bottom. */
function facadeTexture(glow = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const paint = night(ctx, glow);
  paint('#ffffff');
  ctx.fillRect(0, 0, 128, 256);
  const floors = 8;
  const fh = 256 / floors;
  for (let f = 0; f < floors; f++) {
    const y = f * fh;
    // A thin cornice under every floor.
    paint('#e6e0d6');
    ctx.fillRect(0, y + fh - 3, 128, 3);
    if (f === floors - 1) {
      // Shops: dark windows under striped awnings.
      paint('#2b2622', 0.8);
      for (let k = 0; k < 4; k++) ctx.fillRect(4 + k * 32, y + 10, 24, fh - 12);
      for (let k = 0; k < 4; k++) {
        const col = ['#c8102e', '#1b5e3a', '#1d4fa8', '#7a1f3d'][Math.floor(r() * 4)];
        for (let st = 0; st < 6; st++) {
          paint(st % 2 ? '#ffffff' : col);
          ctx.fillRect(2 + k * 32 + st * 4.6, y + 4, 4.6, 8);
        }
      }
      continue;
    }
    for (let k = 0; k < 4; k++) {
      const x = 6 + k * 32;
      const open = r() < 0.55;
      // Window, its two shutters, and a balcony rail in front.
      paint('#2b3440', 0.35);
      ctx.fillRect(x + 5, y + 6, 10, 18);
      paint(r() < 0.6 ? '#5c7a5a' : '#c9b78f');
      if (open) {
        ctx.fillRect(x, y + 6, 5, 18);
        ctx.fillRect(x + 15, y + 6, 5, 18);
      } else ctx.fillRect(x + 5, y + 6, 10, 18);
      if (r() < 0.6) {
        paint('#d8d4cc');
        ctx.fillRect(x - 2, y + 22, 24, 3);
        paint('#9a958c');
        for (let b = 0; b < 6; b++) ctx.fillRect(x - 1 + b * 4, y + 18, 1, 5);
        // People watching from the balcony.
        const people = Math.floor(r() * 3);
        for (let p = 0; p < people; p++) {
          paint(['#d22b2b', '#1f5fd1', '#f2d22e', '#1b1b1b', '#ffffff', '#ff8a00'][Math.floor(r() * 6)]);
          ctx.fillRect(x + 2 + p * 7, y + 13, 4, 7);
          paint('#e0b090');
          ctx.fillRect(x + 3 + p * 7, y + 10, 2, 3);
        }
      }
    }
  }
  // The roof tiles, in the corner the boxes' tops are mapped to.
  paint('#b5532f');
  ctx.fillRect(0, 0, 8, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A downtown front: a grid of windows over a glass shop floor, stone bands between floors. */
function downtownTexture(glow = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  let seed = 11;
  const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const paint = night(ctx, glow);
  paint('#ffffff');
  ctx.fillRect(0, 0, 128, 256);
  const floors = 12;
  const fh = 256 / floors;
  for (let f = 0; f < floors; f++) {
    const y = f * fh;
    paint('#e2e2e2');
    ctx.fillRect(0, y + fh - 2, 128, 2);
    if (f === floors - 1) {
      paint('#26313b');
      ctx.fillRect(3, y + 3, 122, fh - 4);
      paint('#9fb4c4', 1);
      for (let k = 0; k < 6; k++) ctx.fillRect(6 + k * 20, y + 5, 15, fh - 9);
      continue;
    }
    for (let k = 0; k < 6; k++) {
      const lit = r();
      paint(lit < 0.15 ? '#c9b98a' : lit < 0.55 ? '#3a4652' : '#56687a', lit < 0.45 ? 1 : 0);
      ctx.fillRect(5 + k * 20, y + 4, 13, fh - 9);
      paint('#d8d8d8');
      ctx.fillRect(11 + k * 20, y + 4, 1, fh - 9);
    }
  }
  paint('#5a5d61');
  ctx.fillRect(0, 0, 8, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Sets the fill: the day colour, or for the night map black, with lit windows warm
 * (`lit` = the chance this window is lit, by its own random numbers so the layout matches the day map).
 */
function night(ctx: CanvasRenderingContext2D, glow: boolean): (color: string, lit?: number) => void {
  let seed = 3;
  const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  return (color, lit = 0) => {
    if (!glow) ctx.fillStyle = color;
    else ctx.fillStyle = lit > 0 && r() < lit ? (r() < 0.7 ? '#ffd08a' : '#fff1d0') : '#000000';
  };
}

/** A unit box (base at 0) with its top mapped to the roof-tile corner of the facade texture. */
function facadeBox(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // Face 2 is +y (the roof), face 3 -y.
  for (const f of [2, 3]) for (let i = 0; i < 4; i++) uv.setXY(f * 4 + i, 0.02 + (i % 2) * 0.02, 0.98 - Math.floor(i / 2) * 0.01);
  uv.needsUpdate = true;
  return geo;
}

/** `riviera`: pastel walls, shutters, balconies (Monaco); `downtown`: brick, stone and glass, taller. */
export type FacadeStyle = 'riviera' | 'downtown';

export class Riviera {
  private readonly facades: { x: number; y: number; z0: number; z1: number; w: number; d: number; angle: number; style: FacadeStyle }[] = [];
  /** Facade footprints (trees and stands keep out; facades themselves may touch). */
  private readonly lots: { x: number; y: number; r: number }[] = [];
  private readonly palms: { x: number; y: number; z: number; s: number; yaw: number; lean: number }[] = [];

  constructor(private readonly k: RivieraKit) {}

  /** In a facade's footprint. */
  inLot(x: number, y: number, margin: number): boolean {
    for (const l of this.lots) if ((x - l.x) ** 2 + (y - l.y) ** 2 < (l.r + margin) ** 2) return true;
    return false;
  }

  /** Blocks shoulder to shoulder just behind the barriers, uneven heights up to `tall` m. */
  addFacades(from: number, to: number, side: number, gap: number, style: FacadeStyle = 'riviera', tall = 36): void {
    const k = this.k;
    const idx = k.range(from, to);
    let next = 0;
    for (let j = 0; j < idx.length; j++) {
      if (j < next) continue;
      const s = k.ss[idx[j]];
      if (k.pitSide(s, side)) continue;
      const w = style === 'downtown' ? 18 + k.rnd() * 16 : 14 + k.rnd() * 12;
      const d = style === 'downtown' ? 16 + k.rnd() * 10 : 12 + k.rnd() * 8;
      const off = k.wall(s, side) + gap + d / 2;
      const p = at(s, side * off);
      const corner = (o: number, a: number) => at(s, side * (off + o), 0, a);
      const corners = [corner(-d / 2, -w / 2), corner(-d / 2, w / 2), corner(d / 2, -w / 2), corner(d / 2, w / 2), p];
      if (!corners.every((c) => k.clear(c[0], c[2], 1.2) && !k.blocked(c[0], c[2], 1))) continue;
      // Built down the hillside to the land, up from the road.
      const ground = Math.min(k.groundAt(p[0], p[2]), s.z);
      const h = Math.min(14, tall * 0.5) + k.rnd() * (tall - Math.min(14, tall * 0.5));
      this.facades.push({ x: p[0], y: p[2], z0: ground - 4, z1: s.z + h, w, d, angle: Math.atan2(s.ty, s.tx), style });
      this.lots.push({ x: p[0], y: p[2], r: Math.max(w, d) * 0.55 });
      // The next block starts where this one ends (samples are 2 m apart).
      next = j + Math.ceil(w / 2);
    }
  }

  /** The Casino: cream stone, copper roofs, two corner towers, a dome, gardens and a fountain. */
  addCasino(f: number, side: number, gap: number): void {
    const k = this.k;
    const s = k.sample(f);
    const r = 30;
    const p = k.spot(s, side, gap, r);
    if (!p) return;
    const g = k.groundAt(p[0], p[2]);
    const base = Math.min(g, s.z) - 3;
    const top = s.z;
    // Local frame: a along the road, o away from it.
    const tx = s.tx, ty = s.ty, nx = s.nx * side, ny = s.ny * side;
    const pt = (o: number, a: number, h: number): V3 => [p[0] + nx * o + tx * a, top + h, p[2] + ny * o + ty * a];
    const ptb = (o: number, a: number): V3 => [p[0] + nx * o + tx * a, base, p[2] + ny * o + ty * a];
    const q = k.solid;
    const box = (o0: number, o1: number, a0: number, a1: number, h0: number | null, h1: number, c: string, shrink = 0) => {
      const b = (o: number, a: number): V3 => (h0 === null ? ptb(o, a) : pt(o, a, h0));
      q.box(
        [b(o0, a0), b(o0, a1), b(o1, a1), b(o1, a0)],
        [pt(o0 + shrink, a0 + shrink, h1), pt(o0 + shrink, a1 - shrink, h1), pt(o1 - shrink, a1 - shrink, h1), pt(o1 - shrink, a0 + shrink, h1)],
        c,
      );
    };
    // Main hall.
    box(-12, 12, -22, 22, null, 13, CREAM);
    box(-12.3, 12.3, -22.3, 22.3, 12.4, 13.4, '#f6ecd2');
    box(-11, 11, -21, 21, 13.4, 16, '#7fae99', 3);
    // Arched windows and doors on the front (towards the track: o = -12).
    for (let a = -18; a <= 18; a += 4.5) {
      q.quad(pt(-12.05, a - 1.1, 2.5), pt(-12.05, a + 1.1, 2.5), pt(-12.05, a + 1.1, 8), pt(-12.05, a - 1.1, 8), '#4a3c30');
      q.quad(pt(-12.05, a - 0.7, 9.5), pt(-12.05, a + 0.7, 9.5), pt(-12.05, a + 0.7, 11.5), pt(-12.05, a - 0.7, 11.5), '#4a3c30');
    }
    // Entrance porch with columns.
    box(-16, -12, -6, 6, 0, 0.6, '#f6ecd2');
    for (let a = -5; a <= 5; a += 2.5) box(-15.5, -15, a - 0.25, a + 0.25, 0.6, 7, '#f6ecd2');
    box(-16.3, -12, -6.3, 6.3, 7, 8.2, '#f6ecd2');
    // Corner towers with copper pyramids and a spire.
    for (const a of [-22, 22]) {
      box(-13, -5, a - 4, a + 4, null, 20, CREAM);
      box(-13.3, -4.7, a - 4.3, a + 4.3, 19.4, 20.4, '#f6ecd2');
      box(-13, -5, a - 4, a + 4, 20.4, 27, COPPER, 3.8);
      box(-9.15, -8.85, a - 0.15, a + 0.15, 27, 30, '#c9a548');
    }
    // Central dome: a drum, stepped copper shells, a lantern.
    box(-6, 6, -6, 6, 13, 17.5, CREAM);
    box(-5.5, 5.5, -5.5, 5.5, 17.5, 20.5, COPPER, 1.2);
    box(-4, 4, -4, 4, 20.5, 22.5, COPPER, 1.6);
    box(-1.2, 1.2, -1.2, 1.2, 22.5, 25, '#f6ecd2');
    // Gardens down to the road: lawn, flower beds, paths, a fountain.
    const front = -16;
    const far = -(gap + r) + 2;
    if (far < front - 4) {
      q.quad(pt(far, -26, 0.05), pt(far, 26, 0.05), pt(front, 26, 0.05), pt(front, -26, 0.05), '#4e8a3a', true);
      q.quad(pt(far, -2.5, 0.08), pt(far, 2.5, 0.08), pt(front, 2.5, 0.08), pt(front, -2.5, 0.08), '#d9c9a3', true);
      for (const a of [-18, -9, 9, 18]) {
        q.quad(pt(far + 3, a - 3, 0.1), pt(far + 3, a + 3, 0.1), pt(front - 3, a + 3, 0.1), pt(front - 3, a - 3, 0.1), k.rnd() < 0.5 ? '#c8102e' : '#f2b705', true);
      }
      const fc = (far + front) / 2;
      const ring = 10;
      for (let i = 0; i < ring; i++) {
        const a0 = (i / ring) * Math.PI * 2, a1 = ((i + 1) / ring) * Math.PI * 2;
        const c = (rad: number, a: number, h: number) => pt(fc + Math.cos(a) * rad, Math.sin(a) * rad, h);
        q.quad(c(4, a0, 0), c(4, a1, 0), c(4, a1, 0.7), c(4, a0, 0.7), '#e8e0cc');
        q.quad(c(4, a0, 0.7), c(4, a1, 0.7), c(3.5, a1, 0.7), c(3.5, a0, 0.7), '#f2ecdc');
        q.quad(c(3.5, a0, 0.5), c(3.5, a1, 0.5), c(0.01, a1, 0.5), c(0.01, a0, 0.5), '#4fb3d9', true);
      }
      box(fc - 0.4, fc + 0.4, -0.4, 0.4, 0.5, 2.6, '#e8e0cc');
      box(fc - 0.9, fc + 0.9, -0.9, 0.9, 2.6, 2.8, '#e8e0cc');
    }
    // Gardens included: stands keep out of them.
    k.keep(p[0], p[2], r + gap + 2);
  }

  /** A rock out to sea with an old town and a palace on top (Monaco-Ville). */
  addRock(f: number, side: number, gap: number, size: number): void {
    const k = this.k;
    const s = k.sample(f);
    const p = k.spot(s, side, gap, size);
    if (!p) return;
    const q = k.solid;
    const g = k.groundAt(p[0], p[2]);
    const tx = s.tx, ty = s.ty, nx = s.nx * side, ny = s.ny * side;
    const pt = (o: number, a: number, h: number): V3 => [p[0] + nx * o + tx * a, g + h, p[2] + ny * o + ty * a];
    // Cliffs: tapered blocks, long along the shore.
    const height = size * 0.6;
    const blocks: { o: number; a: number; w: number; d: number; h: number }[] = [
      { o: 0, a: 0, w: size * 1.6, d: size * 0.8, h: height },
      { o: -size * 0.15, a: -size * 0.7, w: size * 0.8, d: size * 0.6, h: height * 0.85 },
      { o: size * 0.1, a: size * 0.75, w: size * 0.7, d: size * 0.6, h: height * 0.8 },
      { o: size * 0.3, a: 0, w: size * 1.2, d: size * 0.5, h: height * 0.7 },
      { o: -size * 0.35, a: size * 0.2, w: size * 0.9, d: size * 0.4, h: height * 0.55 },
    ];
    for (const b of blocks) {
      const t = 0.15 * Math.min(b.w, b.d);
      q.box(
        [pt(b.o - b.d / 2, b.a - b.w / 2, -6), pt(b.o - b.d / 2, b.a + b.w / 2, -6), pt(b.o + b.d / 2, b.a + b.w / 2, -6), pt(b.o + b.d / 2, b.a - b.w / 2, -6)],
        [pt(b.o - b.d / 2 + t, b.a - b.w / 2 + t, b.h), pt(b.o - b.d / 2 + t, b.a + b.w / 2 - t, b.h), pt(b.o + b.d / 2 - t, b.a + b.w / 2 - t, b.h), pt(b.o + b.d / 2 - t, b.a - b.w / 2 + t, b.h)],
        ROCK[Math.floor(k.rnd() * ROCK.length)],
      );
    }
    // Pines and gardens on top.
    const topW = size * 1.6 - 0.3 * size * 0.8;
    const topD = size * 0.8 - 0.3 * size * 0.8;
    q.quad(pt(-topD / 2, -topW / 2, height + 0.1), pt(-topD / 2, topW / 2, height + 0.1), pt(topD / 2, topW / 2, height + 0.1), pt(topD / 2, -topW / 2, height + 0.1), '#5d7f45', true);
    const box = (o0: number, o1: number, a0: number, a1: number, h0: number, h1: number, c: string, shrink = 0) =>
      q.box(
        [pt(o0, a0, h0), pt(o0, a1, h0), pt(o1, a1, h0), pt(o1, a0, h0)],
        [pt(o0 + shrink, a0 + shrink, h1), pt(o0 + shrink, a1 - shrink, h1), pt(o1 - shrink, a1 - shrink, h1), pt(o1 - shrink, a0 + shrink, h1)],
        c,
      );
    const h = height;
    // The palace: a long cream block round a courtyard, crenellated towers, a flag.
    box(-size * 0.15, size * 0.1, -size * 0.3, size * 0.2, h, h + 9, '#efe0c0');
    box(-size * 0.16, size * 0.11, -size * 0.31, size * 0.21, h + 9, h + 9.6, '#d9c6a0');
    for (let a = -size * 0.3; a <= size * 0.2; a += 3) box(-size * 0.16, -size * 0.16 + 0.8, a, a + 1.4, h + 9.6, h + 10.6, '#d9c6a0');
    for (const a of [-size * 0.3, size * 0.2]) {
      box(-size * 0.17, -size * 0.17 + 6, a - 3, a + 3, h, h + 15, '#efe0c0');
      for (let i = 0; i < 4; i++) box(-size * 0.17 + i * 1.6, -size * 0.17 + i * 1.6 + 0.9, a - 3, a + 3, h + 15, h + 16.2, '#d9c6a0');
    }
    const fo = -size * 0.17 + 3;
    const fa = size * 0.2;
    box(fo - 0.1, fo + 0.1, fa - 0.1, fa + 0.1, h + 16, h + 22, '#9aa1a8');
    q.quad(pt(fo, fa, h + 21.8), pt(fo, fa + 3, h + 21.8), pt(fo, fa + 3, h + 20.6), pt(fo, fa, h + 20.6), '#d0101c');
    q.quad(pt(fo, fa, h + 20.6), pt(fo, fa + 3, h + 20.6), pt(fo, fa + 3, h + 19.4), pt(fo, fa, h + 19.4), '#ffffff');
    // The cathedral: white with a tall nave and a bell tower.
    box(size * 0.05, size * 0.25, size * 0.3, size * 0.55, h, h + 12, '#f4f1ea');
    box(size * 0.05, size * 0.25, size * 0.3, size * 0.55, h + 12, h + 15, '#c9c3b6', 4);
    box(size * 0.1, size * 0.16, size * 0.55, size * 0.61, h, h + 22, '#f4f1ea');
    // The old town's houses packed round them.
    for (let i = 0; i < 26; i++) {
      const o = (k.rnd() - 0.5) * topD * 0.9;
      const a = (k.rnd() - 0.5) * topW * 0.9;
      if (o > -size * 0.2 && o < size * 0.15 && a > -size * 0.35 && a < size * 0.25) continue;
      if (o > size * 0.03 && a > size * 0.28 && a < size * 0.63) continue;
      const w = 4 + k.rnd() * 5;
      const hh = 6 + k.rnd() * 8;
      box(o - w / 2, o + w / 2, a - w / 2, a + w / 2, h, h + hh, PASTELS[Math.floor(k.rnd() * PASTELS.length)]);
      box(o - w / 2 - 0.2, o + w / 2 + 0.2, a - w / 2 - 0.2, a + w / 2 + 0.2, h + hh, h + hh + 1.6, '#b5532f', w / 2);
    }
    k.keep(p[0], p[2], size * 1.1);
  }

  /** A swimming pool on a deck over the harbour, with lanes, loungers and parasols. */
  addPool(f: number, side: number, gap: number): void {
    const k = this.k;
    const s = k.sample(f);
    const q = k.solid;
    const w0 = k.wall(s, side) + gap;
    const o = (v: number) => side * (w0 + v);
    const deck = -0.35;
    // The deck, from below the water up to just under the road.
    q.box(
      [at(s, o(0), -6, -24), at(s, o(0), -6, 24), at(s, o(36), -6, 24), at(s, o(36), -6, -24)],
      [at(s, o(0), deck, -24), at(s, o(0), deck, 24), at(s, o(36), deck, 24), at(s, o(36), deck, -24)],
      '#f1ede4',
    );
    // The pool and its lanes.
    q.quad(at(s, o(8), deck + 0.03, -16), at(s, o(8), deck + 0.03, 16), at(s, o(28), deck + 0.03, 16), at(s, o(28), deck + 0.03, -16), '#36c3e0', true);
    for (let l = 1; l < 6; l++) {
      const v = 8 + l * (20 / 6);
      q.quad(at(s, o(v - 0.12), deck + 0.05, -15.5), at(s, o(v - 0.12), deck + 0.05, 15.5), at(s, o(v + 0.12), deck + 0.05, 15.5), at(s, o(v + 0.12), deck + 0.05, -15.5), '#e8fbff', true);
    }
    // Loungers along the far side and parasols.
    for (let a = -20; a <= 20; a += 4) {
      q.box(
        [at(s, o(31), deck, a - 0.4), at(s, o(31), deck, a + 0.4), at(s, o(33), deck, a + 0.4), at(s, o(33), deck, a - 0.4)],
        [at(s, o(31), deck + 0.45, a - 0.4), at(s, o(31), deck + 0.45, a + 0.4), at(s, o(33), deck + 0.45, a + 0.4), at(s, o(33), deck + 0.45, a - 0.4)],
        '#ffffff',
      );
      if ((a / 4) % 2 === 0) {
        const c = at(s, o(34.5), deck + 2.6, a);
        const r = 1.6;
        const col = k.rnd() < 0.5 ? '#d0101c' : '#1d4fa8';
        for (let i = 0; i < 6; i++) {
          const a0 = (i / 6) * Math.PI * 2, a1 = ((i + 1) / 6) * Math.PI * 2;
          q.quad(c, c, [c[0] + Math.cos(a1) * r, c[1] - 0.5, c[2] + Math.sin(a1) * r], [c[0] + Math.cos(a0) * r, c[1] - 0.5, c[2] + Math.sin(a0) * r], i % 2 ? '#ffffff' : col);
        }
        q.box(
          [at(s, o(34.45), deck, a - 0.05), at(s, o(34.45), deck, a + 0.05), at(s, o(34.55), deck, a + 0.05), at(s, o(34.55), deck, a - 0.05)],
          [at(s, o(34.45), deck + 2.6, a - 0.05), at(s, o(34.45), deck + 2.6, a + 0.05), at(s, o(34.55), deck + 2.6, a + 0.05), at(s, o(34.55), deck + 2.6, a - 0.05)],
          '#8a8f96',
        );
      }
    }
    const c = at(s, o(18));
    k.keep(c[0], c[2], 30);
  }

  /** Palm trees in a row `gap` m past the wall, every ~13 m. */
  addPalms(from: number, to: number, side: number, gap: number): void {
    const k = this.k;
    for (const i of k.range(from, to, 6 + Math.floor(k.rnd() * 2))) {
      const s = k.ss[i];
      if (k.pitSide(s, side)) continue;
      const p = at(s, side * (k.wall(s, side) + gap), 0, (k.rnd() - 0.5) * 3);
      if (!k.clear(p[0], p[2], 0.8) || k.blocked(p[0], p[2], 0.3)) continue;
      this.palms.push({ x: p[0], y: p[2], z: Math.min(s.z, k.groundAt(p[0], p[2]) + 0.5) - 0.3, s: 0.8 + k.rnd() * 0.5, yaw: k.rnd() * Math.PI * 2, lean: (k.rnd() - 0.5) * 0.2 });
    }
  }

  /** Make the instanced meshes (after every landmark has been added). */
  build(): void {
    const k = this.k;
    for (const style of ['riviera', 'downtown'] as const) {
      const list = this.facades.filter((f) => f.style === style);
      if (list.length === 0) continue;
      const geo = facadeBox();
      const tex = style === 'riviera' ? facadeTexture() : downtownTexture();
      const glow = k.night ? (style === 'riviera' ? facadeTexture(true) : downtownTexture(true)) : null;
      const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: glow ? '#ffffff' : '#000000', emissiveMap: glow, emissiveIntensity: 0.9 });
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const m = new THREE.Matrix4();
      const qt = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      const c = new THREE.Color();
      const tints = style === 'riviera' ? PASTELS : DOWNTOWN;
      list.forEach((f, i) => {
        qt.setFromAxisAngle(up, -f.angle);
        m.compose(new THREE.Vector3(f.x, f.z0, f.y), qt, new THREE.Vector3(f.w, f.z1 - f.z0, f.d));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, c.set(tints[Math.floor(k.rnd() * tints.length)]));
      });
      mesh.computeBoundingSphere();
      k.add(mesh, geo, tex, mat, ...(glow ? [glow] : []));
    }
    if (this.palms.length > 0) {
      const trunk = new THREE.CylinderGeometry(0.17, 0.32, 9, 6);
      trunk.translate(0, 4.5, 0);
      const crown = palmCrown();
      const trunkMat = new THREE.MeshLambertMaterial({ color: '#8a6a4a', flatShading: true });
      const crownMat = new THREE.MeshLambertMaterial({ color: '#3f7a2e', side: THREE.DoubleSide, flatShading: true });
      const trunks = new THREE.InstancedMesh(trunk, trunkMat, this.palms.length);
      const crowns = new THREE.InstancedMesh(crown, crownMat, this.palms.length);
      const m = new THREE.Matrix4();
      const e = new THREE.Euler();
      const qt = new THREE.Quaternion();
      const c = new THREE.Color();
      this.palms.forEach((p, i) => {
        e.set(p.lean, p.yaw, p.lean * 0.5, 'YXZ');
        qt.setFromEuler(e);
        m.compose(new THREE.Vector3(p.x, p.z, p.y), qt, new THREE.Vector3(p.s, p.s, p.s));
        trunks.setMatrixAt(i, m);
        crowns.setMatrixAt(i, m);
        crowns.setColorAt(i, c.setHSL(0.27 + k.rnd() * 0.06, 0.5, 0.24 + k.rnd() * 0.08));
      });
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      k.add(trunks, trunk, trunkMat);
      k.add(crowns, crown, crownMat);
    }
  }
}

/** Eight drooping fronds round the top of a 9 m trunk. */
export function palmCrown(): THREE.BufferGeometry {
  const pos: number[] = [];
  const top = 9;
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const cx = Math.cos(a), cz = Math.sin(a);
    // Across the frond.
    const px = -cz, pz = cx;
    const pts = [
      [0, top, 0, 0.15],
      [1.4, top + 0.7, 0, 0.55],
      [2.8, top + 0.6, 0, 0.6],
      [4.2, top - 0.4, 0, 0.35],
      [5, top - 1.6, 0, 0.02],
    ];
    for (let j = 0; j < pts.length - 1; j++) {
      const [r0, h0, , w0] = pts[j];
      const [r1, h1, , w1] = pts[j + 1];
      const a0: V3 = [cx * r0 + px * w0, h0, cz * r0 + pz * w0];
      const b0: V3 = [cx * r0 - px * w0, h0 - 0.15, cz * r0 - pz * w0];
      const a1: V3 = [cx * r1 + px * w1, h1, cz * r1 + pz * w1];
      const b1: V3 = [cx * r1 - px * w1, h1 - 0.15, cz * r1 - pz * w1];
      pos.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
