import type { Track } from '../track/track';
import type { RuinRun } from '../track/types';
import type { V3 } from './carModel';
import type { QuadBuilder } from './trackMesh';

/**
 * Old track beside the circuit, where it really runs (OpenStreetMap, `scripts/osm-ruins.ts`):
 * Monza's 1955 banked oval. A weathered concrete strip, banked up on the outside of its curves
 * with a steep wall below the rim, carried over the road course on bridges. Looks only, in the
 * shared merged mesh; trees and stands keep off it.
 */
export function buildRuins(
  runs: RuinRun[],
  track: Track,
  q: QuadBuilder,
  groundAt: (x: number, y: number) => number,
  keep: (x: number, y: number, r: number) => void,
): void {
  const W = 10;
  const BANK = 4.5;
  /** Radius (game m) at which the banking is fully steep. */
  const FULL = 170;
  /** Within the walls the old track only passes overhead, at least this high over the road (m)... */
  const CLEARANCE = 5;
  /** ...as a deck this thick. */
  const DECK = 1.2;
  for (const line of chain(runs)) {
    const pts = densify(line, 4);
    const n = pts.length;
    if (n < 3) continue;
    // Signed curvature, smoothed, from neighbours a few points apart.
    const k = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 4)], b = pts[i], c = pts[Math.min(n - 1, i + 4)];
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const la = Math.hypot(ux, uy), lb = Math.hypot(vx, vy);
      if (la < 1e-6 || lb < 1e-6) return 0;
      const cross = (ux * vy - uy * vx) / (la * lb);
      return (2 * cross) / (la + lb);
    });
    const kS = k.map((_, i) => {
      let s = 0, m = 0;
      for (let j = Math.max(0, i - 6); j <= Math.min(n - 1, i + 6); j++, m++) s += k[j];
      return s / m;
    });
    // The deck: on the ground, or over the road on a bridge (ramps 40 m either side).
    const road = pts.map((p) => {
      const h = track.roadHeight(p.x, p.y);
      return h ? h.z : 0;
    });
    const deck = pts.map((p) => groundAt(p.x, p.y) + 0.15);
    const lift = pts.map((p, i) => (p.bridge ? Math.max(0, Math.max(...near(road, i, 6)) + 7 - deck[i]) : 0));
    const ramp = lift.map((_, i) => {
      let best = 0;
      for (let j = Math.max(0, i - 10); j <= Math.min(n - 1, i + 10); j++) best = Math.max(best, lift[j] * (1 - Math.abs(i - j) / 11));
      return best;
    });
    let prev: { l: V3; r: V3; lo: V3; ro: V3; skip: boolean; overhead: boolean } | null = null;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const tx = (b.x - a.x) / tl, ty = (b.y - a.y) / tl;
      // Right-hand normal; the outside of a left turn (k > 0) is on the right.
      const nx = -ty, ny = tx;
      const out = kS[i] >= 0 ? 1 : -1;
      const steep = Math.min(1, Math.abs(kS[i]) * FULL);
      const y0 = deck[i] + ramp[i];
      const hl = out < 0 ? BANK * steep : 0, hr = out > 0 ? BANK * steep : 0;
      const l: V3 = [p.x - (nx * W) / 2, y0 + hl, p.y - (ny * W) / 2];
      const r: V3 = [p.x + (nx * W) / 2, y0 + hr, p.y + (ny * W) / 2];
      // Within the road course's walls (road, kerbs, run-off) it may only pass overhead, as a thin
      // deck high enough to drive under; anywhere lower it is left out (the shared straight, or
      // where it runs through a run-off at half scale, as at Curva Grande). Never a wall down to
      // the ground there: that blocked the road where it crosses on its bridge.
      const hit = track.query(p.x, p.y);
      const inside = !!hit && Math.abs(hit.d) < (hit.d >= 0 ? hit.sample.wallR : hit.sample.wallL) + W / 2 + BANK + 2;
      const clearance = y0 - (hit ? (track.roadHeight(p.x, p.y)?.z ?? 0) : 0);
      const overhead = inside && clearance >= CLEARANCE;
      const onTrack = inside && !overhead;
      const depth = (v: V3) => (overhead ? v[1] - DECK : Math.min(groundAt(v[0], v[2]), y0) - 1);
      const lo: V3 = [l[0], depth(l), l[2]];
      const ro: V3 = [r[0], depth(r), r[2]];
      if (prev && !prev.skip && !onTrack) {
        const tone = i % 6 < 3 ? '#a8a498' : '#9e9a8e';
        q.quad(prev.l, prev.r, r, l, tone, true);
        // A deck over the road has an underside.
        if (overhead || prev.overhead) q.quad(prev.lo, prev.ro, ro, lo, '#77746c');
        // The rim walls, and the face down to the ground under each edge.
        q.quad(prev.l, l, lo, prev.lo, '#8d897f');
        q.quad(prev.r, r, ro, prev.ro, '#8d897f');
        const up = (v: V3): V3 => [v[0], v[1] + 1, v[2]];
        if (out < 0 || steep < 0.05) q.quad(prev.l, l, up(l), up(prev.l), '#b9b6ad');
        if (out > 0 || steep < 0.05) q.quad(prev.r, r, up(r), up(prev.r), '#b9b6ad');
        // Moss and dark streaks where the old surface has weathered.
        if ((i * 7) % 11 === 0) {
          const m = (u: V3, v: V3, t: number): V3 => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t + 0.03, u[2] + (v[2] - u[2]) * t];
          q.quad(m(prev.l, prev.r, 0.1), m(prev.l, prev.r, 0.45), m(l, r, 0.45), m(l, r, 0.1), '#7d8a6a', true);
        }
      }
      if (i % 4 === 0) keep(p.x, p.y, W * 0.7 + BANK);
      prev = { l, r, lo, ro, skip: onTrack, overhead };
    }
  }
}

function near(a: number[], i: number, r: number): number[] {
  return a.slice(Math.max(0, i - r), Math.min(a.length, i + r + 1));
}

type P = { x: number; y: number; bridge: boolean };

/** Runs joined end to end into lines, each point knowing if it's on a bridge. */
function chain(runs: RuinRun[]): P[][] {
  const left = runs.map((r) => r.pts.map(([x, y]) => ({ x, y, bridge: r.bridge })));
  const lines: P[][] = [];
  const meet = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
  while (left.length) {
    const line = left.shift()!;
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const r = left[i];
        if (meet(line[line.length - 1], r[0])) line.push(...r.slice(1));
        else if (meet(line[line.length - 1], r[r.length - 1])) line.push(...r.slice(0, -1).reverse());
        else if (meet(line[0], r[r.length - 1])) line.unshift(...r.slice(0, -1));
        else if (meet(line[0], r[0])) line.unshift(...r.slice(1).reverse());
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Points every `step` m along the line. */
function densify(line: P[], step: number): P[] {
  const out: P[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1];
    const m = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let j = 0; j < m; j++) out.push({ x: a.x + ((b.x - a.x) * j) / m, y: a.y + ((b.y - a.y) * j) / m, bridge: a.bridge || b.bridge });
  }
  out.push(line[line.length - 1]);
  return out;
}
