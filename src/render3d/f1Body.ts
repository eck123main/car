import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Livery } from '../render/livery';
import { CARBON } from './cockpitKit';
import { QuadBuilder } from './trackMesh';

/**
 * The F1 car's shapes (2022-era: low nose on a four-element front wing, sidepods with an undercut
 * and a downwash ramp, a coke-bottle engine cover with a narrow airbox and a fin, a shaped floor
 * with a diffuser, a rear wing whose tips roll into the endplates, a beam wing, aero wishbones,
 * low-profile tyres on 18 inch rims). Car frame as in `carModel.ts`: x forward, y up, z right.
 * Bodies are lofted: cross-sections that change smoothly along the car, joined by quads.
 */

type V3 = [number, number, number];
type Keys = [number, number][];

const DARK = '#0d0d0f';
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};

/** A value from keyframes (x ascending), eased between them. */
function interp(keys: Keys, x: number): number {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, v1] = keys[i];
    if (x <= x1) {
      const [x0, v0] = keys[i - 1];
      return v0 + (v1 - v0) * smooth((x - x0) / (x1 - x0));
    }
  }
  return keys[keys.length - 1][1];
}

/** A cross-section: half width, bottom, top, squareness (2 = ellipse, higher = boxier), how much narrower the top is (0-1). */
interface Section {
  hz: number;
  b: number;
  t: number;
  n: number;
  k: number;
  /** Centre across (default 0). */
  z?: number;
}

/** A point on a section's outline at angle a (0 = right side, pi/2 = top), as [y, z]. */
function sectionPoint(s: Section, a: number): [number, number] {
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const e = 2 / s.n;
  const v = Math.sign(sn) * Math.abs(sn) ** e;
  const y = (s.b + s.t) / 2 + ((s.t - s.b) / 2) * v;
  const up = (v + 1) / 2;
  const z = s.hz * Math.sign(c) * Math.abs(c) ** e * (1 - s.k * up * up);
  return [y, z + (s.z ?? 0)];
}

/** Angles round a section, with one exactly on the top centre (so a stripe has a grid line to follow). */
function ringAngles(count: number): number[] {
  const a: number[] = [];
  for (let i = 0; i <= count; i++) a.push(Math.PI / 2 + (2 * Math.PI * i) / count);
  return a;
}

/** Paint for a quad of a loft: its middle, and which band round the section it is (0 = the two either side of the top centre). */
type Paint = (x: number, y: number, z: number, band: number) => string;

/** A closed loft from x0 (back) to x1 (front); `cap` closes the ends with a colour (null = open). */
function loft(q: QuadBuilder, x0: number, x1: number, steps: number, sec: (x: number) => Section, paint: Paint, around = 28, caps: [string | null, string | null] = [null, null]): void {
  const angles = ringAngles(around);
  const xs: number[] = [];
  for (let i = 0; i <= steps; i++) xs.push(x0 + ((x1 - x0) * i) / steps);
  const rings = xs.map((x) => {
    const s = sec(x);
    return angles.map((a): V3 => {
      const [y, z] = sectionPoint(s, a);
      return [x, y, z];
    });
  });
  for (let i = 0; i < steps; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < around; j++) {
      const a = r0[j];
      const b = r1[j];
      const c = r1[j + 1];
      const d = r0[j + 1];
      const my = (a[1] + b[1] + c[1] + d[1]) / 4;
      const mz = (a[2] + b[2] + c[2] + d[2]) / 4;
      const band = Math.min(j, around - 1 - j);
      q.quad(a, d, c, b, paint((xs[i] + xs[i + 1]) / 2, my, mz, band));
    }
  }
  caps.forEach((color, end) => {
    if (!color) return;
    const ring = rings[end === 0 ? 0 : steps];
    fan(q, ring, color, end === 0);
  });
}

/** Close a ring of points with triangles from its middle. */
function fan(q: QuadBuilder, ring: V3[], color: string, flip: boolean): void {
  const m: V3 = [0, 0, 0];
  for (const p of ring) for (let i = 0; i < 3; i++) m[i] += p[i] / ring.length;
  for (let j = 0; j < ring.length - 1; j++) {
    if (flip) q.quad(m, ring[j], ring[j + 1], ring[j + 1], color);
    else q.quad(m, ring[j + 1], ring[j], ring[j], color);
  }
}

/** A flat plate from an outline in the x-y plane, `t` thick, centred on z. */
function plate(q: QuadBuilder, outline: [number, number][], z: number, t: number, color: string): void {
  const a = outline.map(([x, y]): V3 => [x, y, z - t / 2]);
  const b = outline.map(([x, y]): V3 => [x, y, z + t / 2]);
  fan(q, [...a, a[0]], color, false);
  fan(q, [...b, b[0]], color, true);
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    q.quad(a[i], a[j], b[j], b[i], color);
  }
}

/** One wing element's shape at a point along its span: leading edge, chord, pitch (+ = trailing edge up), thickness. */
interface Foil {
  x: number;
  y: number;
  chord: number;
  pitch: number;
  thick: number;
}

/** An airfoil's outline: leading edge round the top to the trailing edge and back under (chord share, thickness share). */
const FOIL: [number, number][] = [
  [0, 0],
  [0.06, 0.55],
  [0.3, 1],
  [0.65, 0.7],
  [1, 0.12],
  [1, -0.05],
  [0.55, -0.3],
  [0.15, -0.4],
  [0.03, -0.3],
];

function foilPoint(f: Foil, u: number, v: number, z: number): V3 {
  const c = Math.cos(f.pitch);
  const s = Math.sin(f.pitch);
  const du = u * f.chord;
  const dv = v * f.thick;
  // Chord runs backwards (-x); "up" of the section turns with the pitch.
  return [f.x - du * c - dv * s, f.y + du * s + dv * c, z];
}

/** A wing element across the span `zs`, its shape at each z from `at`, closed at both tips. */
export function wingElement(q: QuadBuilder, zs: number[], at: (z: number) => Foil, color: string | ((z: number) => string)): void {
  const rings = zs.map((z) => {
    const f = at(z);
    return FOIL.map(([u, v]) => foilPoint(f, u, v, z));
  });
  const n = FOIL.length;
  for (let i = 0; i < zs.length - 1; i++) {
    const c = typeof color === 'string' ? color : color((zs[i] + zs[i + 1]) / 2);
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      q.quad(rings[i][j], rings[i + 1][j], rings[i + 1][k], rings[i][k], c);
    }
  }
  const tipColor = typeof color === 'string' ? color : color(zs[0]);
  fan(q, [...rings[0], rings[0][0]], tipColor, true);
  fan(q, [...rings[zs.length - 1], rings[zs.length - 1][0]], tipColor, false);
}

/** Evenly spaced points from a to b. */
function span(a: number, b: number, steps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) out.push(a + ((b - a) * i) / steps);
  return out;
}

/** A thin bar from p to r, `w` wide (fore and aft for a sideways arm) and `t` thick: suspension arms are faired like this. */
function blade(q: QuadBuilder, p: V3, r: V3, w: number, t: number, color: string): void {
  const d = new THREE.Vector3(r[0] - p[0], r[1] - p[1], r[2] - p[2]);
  const u = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0));
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
  u.normalize().multiplyScalar(w / 2);
  const v = new THREE.Vector3().crossVectors(u, d).normalize().multiplyScalar(t / 2);
  const c = (o: V3, su: number, sv: number): V3 => [o[0] + u.x * su + v.x * sv, o[1] + u.y * su + v.y * sv, o[2] + u.z * su + v.z * sv];
  q.box([c(p, -1, -1), c(p, 1, -1), c(r, 1, -1), c(r, -1, -1)], [c(p, -1, 1), c(p, 1, 1), c(r, 1, 1), c(r, -1, 1)], color);
}

/**
 * Smooth shading across edges flatter than `crease` degrees (a loft's sections), keeping sharp
 * edges sharp (a wing's trailing edge, a plate's sides). For non-indexed geometry, as QuadBuilder makes.
 */
export function smoothNormals(geo: THREE.BufferGeometry, crease = 40): void {
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const face = (nrm.array as Float32Array).slice();
  const out = nrm.array as Float32Array;
  const cos = Math.cos((crease * Math.PI) / 180);
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(i);
  }
  for (const g of groups.values()) {
    for (const i of g) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const j of g) {
        const d = face[i * 3] * face[j * 3] + face[i * 3 + 1] * face[j * 3 + 1] + face[i * 3 + 2] * face[j * 3 + 2];
        if (d < cos) continue;
        x += face[j * 3];
        y += face[j * 3 + 1];
        z += face[j * 3 + 2];
      }
      const len = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / len;
      out[i * 3 + 1] = y / len;
      out[i * 3 + 2] = z / len;
    }
  }
  nrm.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------
// The body.

/** The nose and the monocoque ahead of the cockpit (x 0.2 to the tip). */
function noseSection(x: number): Section {
  return {
    hz: interp([[0.2, 0.37], [0.6, 0.33], [1.2, 0.24], [1.75, 0.165], [2.3, 0.12], [2.78, 0.075]], x),
    b: interp([[0.2, 0.09], [1.0, 0.12], [1.7, 0.15], [2.3, 0.12], [2.78, 0.1]], x),
    t: interp([[0.2, 0.645], [0.6, 0.62], [1.2, 0.53], [1.75, 0.43], [2.3, 0.3], [2.78, 0.2]], x),
    n: interp([[0.2, 3.2], [1.5, 2.6], [2.78, 2.3]], x),
    k: interp([[0.2, 0.12], [1.2, 0.25], [2.78, 0.3]], x),
  };
}

/** The engine cover behind the cockpit: tall narrow airbox, then the coke-bottle taper to the gearbox. */
function coverSection(x: number): Section {
  return {
    hz: interp([[-2.35, 0.13], [-2.0, 0.17], [-1.5, 0.25], [-1.1, 0.33], [-0.8, 0.37]], x),
    b: 0.075,
    t: interp([[-2.35, 0.42], [-2.0, 0.5], [-1.5, 0.66], [-1.15, 0.86], [-0.95, 0.99], [-0.8, 0.99]], x),
    n: 2.6,
    k: interp([[-2.35, 0.3], [-1.6, 0.55], [-1.1, 0.74], [-0.8, 0.74]], x),
  };
}

/** The sidepod's outer edge (|z|), top and how deep the undercut is, along the car. */
export function podOuter(x: number): number {
  return interp([[-1.75, 0.3], [-1.5, 0.44], [-0.9, 0.66], [-0.3, 0.77], [0.42, 0.78]], x);
}
export function podTop(x: number): number {
  return interp([[-1.75, 0.16], [-1.4, 0.3], [-0.6, 0.5], [0.0, 0.58], [0.42, 0.6]], x);
}
const POD_FRONT = 0.42;
const POD_BACK = -1.75;
const POD_INNER = 0.27;
/** The sidepod's outline across (0 inner, 1 outer) and up (0 floor, 1 top): the undercut is the cut-away lower outer corner. */
const POD_PROFILE: [number, number][] = [
  [0, 0],
  [0.4, 0],
  [0.62, 0.1],
  [0.8, 0.3],
  [0.93, 0.47],
  [1, 0.62],
  [0.99, 0.78],
  [0.94, 0.9],
  [0.84, 0.97],
  [0.66, 1],
  [0.3, 1],
  [0, 1],
];

function podPoint(x: number, side: number, u: number, v: number): V3 {
  const outer = podOuter(x);
  const top = podTop(x);
  return [x, 0.07 + v * (top - 0.07), side * (POD_INNER + u * (outer - POD_INNER))];
}

function sidepods(q: QuadBuilder, l: Livery): void {
  const pods = l.pods ?? l.body;
  const xs = span(POD_BACK, POD_FRONT, 22);
  for (const side of [-1, 1]) {
    for (let i = 0; i < xs.length - 1; i++) {
      for (let j = 0; j < POD_PROFILE.length - 1; j++) {
        const [u0, v0] = POD_PROFILE[j];
        const [u1, v1] = POD_PROFILE[j + 1];
        const a = podPoint(xs[i], side, u0, v0);
        const b = podPoint(xs[i + 1], side, u0, v0);
        const c = podPoint(xs[i + 1], side, u1, v1);
        const d = podPoint(xs[i], side, u1, v1);
        const mx = (xs[i] + xs[i + 1]) / 2;
        const mv = (v0 + v1) / 2;
        let color = pods;
        if (mv < 0.05) color = CARBON;
        else if (l.flash && mv > 0.66 && mv < 0.93 && mx > -1.35 && mx < 0.3) color = l.flash;
        else if (l.checks && mx < -0.6 && (Math.floor(mx / 0.09) + j) % 2 === 0) color = l.checks;
        if (side > 0) q.quad(a, b, c, d, color);
        else q.quad(a, d, c, b, color);
      }
    }
    // The inlet: a dark mouth in the front face with the bodywork lip round it.
    const ring = POD_PROFILE.map(([u, v]) => podPoint(POD_FRONT, side, u, v));
    const mouth = POD_PROFILE.map(([u, v]) => podPoint(POD_FRONT - 0.04, side, 0.12 + u * 0.8, 0.3 + v * 0.62));
    for (let j = 0; j < ring.length - 1; j++) {
      const color = POD_PROFILE[j][1] < 0.05 ? CARBON : pods;
      if (side > 0) q.quad(ring[j], ring[j + 1], mouth[j + 1], mouth[j], color);
      else q.quad(ring[j], mouth[j], mouth[j + 1], ring[j + 1], color);
    }
    fan(q, [...mouth, mouth[0]], DARK, side < 0);
  }
}

/** The tub round the cockpit: its sides rounded over at the top and the opening's inside walls. */
const TUB: [number, number][] = [
  [0, 0.09],
  [0.22, 0.09],
  [0.32, 0.1],
  [0.36, 0.17],
  [0.372, 0.3],
  [0.372, 0.46],
  [0.362, 0.56],
  [0.345, 0.615],
  [0.318, 0.643],
  [0.292, 0.64],
  [0.28, 0.6],
  [0.28, 0.14],
  [0, 0.14],
];

function tub(q: QuadBuilder, color: string, flash: string | undefined): void {
  const xs = [-0.8, -0.55, -0.3, -0.05, 0.2];
  for (const side of [-1, 1]) {
    for (let i = 0; i < xs.length - 1; i++) {
      for (let j = 0; j < TUB.length - 1; j++) {
        const [z0, y0] = TUB[j];
        const [z1, y1] = TUB[j + 1];
        const a: V3 = [xs[i], y0, side * z0];
        const b: V3 = [xs[i + 1], y0, side * z0];
        const c: V3 = [xs[i + 1], y1, side * z1];
        const d: V3 = [xs[i], y1, side * z1];
        const my = (y0 + y1) / 2;
        const inside = j >= TUB.length - 3;
        const c0 = inside ? CARBON : my < 0.12 ? CARBON : flash && my > 0.5 && my < 0.6 ? flash : color;
        if (side > 0) q.quad(a, b, c, d, c0);
        else q.quad(a, d, c, b, c0);
      }
    }
  }
}

/** Half the floor's width along the car: narrow under the nose, full between the wheels, in ahead of the rear tyres. */
function floorHalf(x: number): number {
  return interp([[-2.35, 0.5], [-1.5, 0.5], [-1.25, 0.66], [-1.05, 0.8], [0.85, 0.8], [1.15, 0.55], [1.35, 0.42]], x);
}

function floor(q: QuadBuilder): void {
  const xs = span(-2.35, 1.35, 30);
  const top = 0.07;
  const bottom = 0.035;
  for (let i = 0; i < xs.length - 1; i++) {
    const [x0, x1] = [xs[i], xs[i + 1]];
    const [w0, w1] = [floorHalf(x0), floorHalf(x1)];
    q.quad([x0, top, -w0], [x0, top, w0], [x1, top, w1], [x1, top, -w1], CARBON);
    q.quad([x0, bottom, -w0], [x1, bottom, -w1], [x1, bottom, w1], [x0, bottom, w0], CARBON);
    for (const side of [-1, 1]) {
      const a: V3 = [x0, bottom, side * w0];
      const b: V3 = [x1, bottom, side * w1];
      const c: V3 = [x1, top, side * w1];
      const d: V3 = [x0, top, side * w0];
      if (side > 0) q.quad(a, b, c, d, CARBON);
      else q.quad(a, d, c, b, CARBON);
      // The floor's edge curls up between the wheels (the edge wing).
      if (x0 > -1.05 && x1 < 0.85) {
        const lip = 0.035 + 0.02 * Math.sin(((x0 + 1.05) / 1.9) * Math.PI);
        const e: V3 = [x0, top + lip, side * (w0 - 0.04)];
        const f: V3 = [x1, top + lip, side * (w1 - 0.04)];
        if (side > 0) q.quad(d, c, f, e, '#1e1f23');
        else q.quad(d, e, f, c, '#1e1f23');
      }
    }
  }
  // Front edge.
  q.quad([1.35, bottom, -0.42], [1.35, bottom, 0.42], [1.35, top, 0.42], [1.35, top, -0.42], CARBON);
  // The diffuser: its roof sweeping up to the tail between two side walls, with strakes.
  const dx = span(-2.42, -1.45, 8);
  const roof = (x: number) => 0.04 + 0.27 * smooth((-1.45 - x) / 0.97) ** 1.3;
  for (let i = 0; i < dx.length - 1; i++) {
    const [x0, x1] = [dx[i], dx[i + 1]];
    q.quad([x0, roof(x0), -0.48], [x1, roof(x1), -0.48], [x1, roof(x1), 0.48], [x0, roof(x0), 0.48], '#0a0a0c');
    for (const z of [-0.48, -0.24, 0, 0.24, 0.48]) {
      q.quad([x0, 0.035, z], [x1, 0.035, z], [x1, roof(x1), z], [x0, roof(x0), z], z === 0 ? '#0a0a0c' : CARBON);
    }
  }
}

/** The livery on the nose, tub and engine cover. */
function spinePaint(l: Livery): Paint {
  const front = l.front ?? l.body;
  return (x, y, z, band) => {
    const onTop = band < 5;
    if (y < 0.12) return CARBON;
    if (l.stripe && band === 0 && x > -2.1) return l.stripe;
    if (x > 1.95) return l.nose;
    if (x > -0.8) return front;
    if (l.checks && x < -0.6 && (Math.floor(x / 0.09) + Math.floor((onTop ? z : y) / 0.09)) % 2 === 0) return l.checks;
    return l.body;
  };
}

export function f1BodyGeometry(l: Livery): THREE.BufferGeometry {
  const q = new QuadBuilder();
  const paint = spinePaint(l);
  floor(q);
  loft(q, 0.2, 2.78, 26, noseSection, paint, 28, [CARBON, l.nose]);
  tub(q, l.front ?? l.body, undefined);
  loft(q, -2.35, -0.8, 18, coverSection, paint, 28, [CARBON, l.body]);
  sidepods(q, l);
  // The airbox's mouth over the driver's head, the roll hoop round it and the T-camera on top.
  const mouth: Section = { hz: 0.13, b: 0.8, t: 0.965, n: 2.4, k: 0.55 };
  const ring = ringAngles(16).map((a): V3 => {
    const [y, z] = sectionPoint(mouth, a);
    return [-0.79, y, z];
  });
  fan(q, ring, DARK, false);
  tbox(q, -0.96, -0.78, 0.07, 0.07, 0.985, 1.045, 0.985, 1.04, '#111113');
  tbox(q, -0.83, -0.79, 0.15, 0.15, 1.0, 1.035, 1.0, 1.035, '#111113');
  // Shark fin from the airbox down the engine cover.
  plate(q, [[-1.02, 0.95], [-1.0, 0.99], [-1.5, 0.92], [-2.22, 0.84], [-2.3, 0.78], [-2.3, 0.45], [-1.6, 0.6], [-1.1, 0.84]], 0, 0.016, l.pods ?? l.body);
  // Gearbox and crash structure, a rain light at its end.
  loft(q, -2.72, -2.3, 4, (x) => ({ hz: interp([[-2.72, 0.06], [-2.3, 0.12]], x), b: interp([[-2.72, 0.25], [-2.3, 0.2]], x), t: interp([[-2.72, 0.37], [-2.3, 0.44]], x), n: 2.6, k: 0.2 }), () => CARBON, 16, [CARBON, null]);
  tbox(q, -2.735, -2.72, 0.07, 0.07, 0.29, 0.33, 0.29, 0.33, '#e8262b');
  // Rear wing pylon: one blade up from the crash structure (the wing itself can come off).
  plate(q, [[-2.52, 0.36], [-2.38, 0.36], [-2.4, 0.62], [-2.36, 0.78], [-2.45, 0.8], [-2.52, 0.62]], 0, 0.035, CARBON);
  // Beam wing: two small elements low behind the diffuser.
  for (const [x, y, pitch] of [[-2.42, 0.31, 0.15], [-2.56, 0.36, 0.45]] as const) {
    wingElement(q, span(-0.46, 0.46, 2), () => ({ x, y, chord: 0.16, pitch, thick: 0.03 }), CARBON);
  }
  // Mirrors on stalks off the sidepods.
  for (const side of [-1, 1]) {
    strut(q, [0.3, 0.6, side * 0.55], [0.3, 0.8, side * 0.62], 0.03, CARBON);
    loft(q, 0.24, 0.35, 2, (x) => ({ hz: 0.12, b: 0.76 + (0.35 - x) * 0.05, t: 0.87, n: 3, k: 0.05, z: side * 0.68 }), () => l.body, 12, [l.body, l.body]);
  }
  // Suspension: faired wishbones, push and pull rods, track rods.
  for (const side of [-1, 1]) {
    const s = (p: V3): V3 => [p[0], p[1], side * p[2]];
    const arm = (a: V3, b: V3) => blade(q, s(a), s(b), 0.055, 0.018, CARBON);
    // Front: the upright sits inside the wheel at x 1.8.
    arm([1.55, 0.46, 0.17], [1.82, 0.47, 0.6]);
    arm([2.05, 0.43, 0.14], [1.82, 0.47, 0.6]);
    arm([1.45, 0.2, 0.2], [1.8, 0.17, 0.6]);
    arm([2.1, 0.17, 0.12], [1.8, 0.17, 0.6]);
    arm([1.77, 0.2, 0.57], [1.6, 0.5, 0.17]);
    arm([1.97, 0.3, 0.14], [1.93, 0.3, 0.6]);
    // Rear: the upright at x -1.75.
    arm([-1.35, 0.48, 0.24], [-1.75, 0.5, 0.55]);
    arm([-2.05, 0.46, 0.15], [-1.75, 0.5, 0.55]);
    arm([-1.3, 0.17, 0.25], [-1.75, 0.16, 0.55]);
    arm([-2.1, 0.17, 0.15], [-1.75, 0.16, 0.55]);
    arm([-1.72, 0.48, 0.53], [-1.5, 0.2, 0.2]);
    arm([-1.95, 0.3, 0.17], [-1.92, 0.3, 0.55]);
    // Brake duct drums inside the wheels.
    tbox(q, 1.65, 1.95, 0.1, 0.1, 0.18, 0.48, 0.18, 0.48, '#141416', side * 0.58);
    tbox(q, -1.92, -1.58, 0.1, 0.1, 0.16, 0.52, 0.16, 0.52, '#141416', side * 0.5);
  }
  const geo = q.build();
  smoothNormals(geo);
  return geo;
}

// Re-implemented here to avoid an import cycle with carModel.ts.
function tbox(q: QuadBuilder, x0: number, x1: number, w0: number, w1: number, b0: number, t0: number, b1: number, t1: number, color: string, z = 0): void {
  q.box(
    [[x0, b0, z - w0 / 2], [x1, b1, z - w1 / 2], [x1, b1, z + w1 / 2], [x0, b0, z + w0 / 2]],
    [[x0, t0, z - w0 / 2], [x1, t1, z - w1 / 2], [x1, t1, z + w1 / 2], [x0, t0, z + w0 / 2]],
    color,
  );
}
function strut(q: QuadBuilder, p: V3, r: V3, t: number, color: string): void {
  blade(q, p, r, t, t, color);
}

// ---------------------------------------------------------------------------------------------
// Wings.

/** Front wing: four elements that sweep back and climb towards the endplates. */
export function f1FrontWingGeometry(l: Livery): THREE.BufferGeometry {
  const q = new QuadBuilder();
  const zs = span(-0.93, 0.93, 24);
  for (let i = 0; i < 4; i++) {
    const color = i === 3 ? l.endplates : l.wings;
    wingElement(
      q,
      zs,
      (z) => {
        const out = smooth((Math.abs(z) - 0.35) / 0.55);
        return {
          x: 2.82 - i * 0.135 - 0.1 * out * (i + 1) * 0.5,
          y: 0.065 + i * (0.045 + 0.03 * out) + 0.03 * out,
          chord: 0.2 - i * 0.025,
          pitch: 0.08 + i * 0.2 + 0.1 * out,
          thick: 0.022 - i * 0.002,
        };
      },
      color,
    );
  }
  for (const side of [-1, 1]) {
    plate(q, [[2.16, 0.05], [2.8, 0.05], [2.86, 0.09], [2.62, 0.22], [2.36, 0.3], [2.2, 0.29]], side * 0.945, 0.022, l.endplates);
  }
  const geo = q.build();
  smoothNormals(geo);
  return geo;
}

/** The rear wing's main plane height at z: its tips roll down into the endplates. */
function rearDroop(z: number): number {
  return 0.1 * smooth((Math.abs(z) - 0.3) / 0.2) ** 1.5;
}

/** Rear wing: the main plane with rolled-down tips, and the endplates (the DRS flap is `f1FlapGeometry`). */
export function f1RearWingGeometry(l: Livery): THREE.BufferGeometry {
  const q = new QuadBuilder();
  wingElement(q, span(-0.49, 0.49, 16), (z) => ({ x: -2.3, y: 0.8 - rearDroop(z), chord: 0.3, pitch: 0.16, thick: 0.045 }), l.wings);
  for (const side of [-1, 1]) {
    plate(q, [[-2.86, 0.66], [-2.5, 0.66], [-2.32, 0.72], [-2.26, 0.8], [-2.28, 0.9], [-2.38, 0.97], [-2.58, 1.01], [-2.86, 1.035]], side * 0.505, 0.022, l.endplates);
  }
  const geo = q.build();
  smoothNormals(geo);
  return geo;
}

/** Where the DRS flap hinges (car frame): at its trailing edge, so opening lifts the leading edge. */
export const FLAP_HINGE: V3 = [-2.82, 1.016, 0];
/** How far the flap turns open (rad). */
export const FLAP_OPEN = 0.5;

/** The DRS flap, in its hinge's frame. */
export function f1FlapGeometry(): THREE.BufferGeometry {
  const q = new QuadBuilder();
  const chord = 0.28;
  const pitch = 0.55;
  const le: [number, number] = [chord * Math.cos(pitch), -chord * Math.sin(pitch)];
  wingElement(q, span(-0.49, 0.49, 16), (z) => ({ x: le[0], y: le[1] - rearDroop(z) * 0.8, chord, pitch, thick: 0.03 }), '#ffffff');
  const geo = q.build();
  smoothNormals(geo);
  return geo;
}

// ---------------------------------------------------------------------------------------------
// Wheels.

/** Rim radius: 18 inch wheels, so the tyres have low sidewalls. */
export const RIM = 0.235;

/** A tyre with rounded shoulders (axis along z), closed on the inside. */
export function tyreGeometry(radius: number, width: number): THREE.BufferGeometry {
  const h = width / 2;
  const rs = 0.055;
  const pts: THREE.Vector2[] = [new THREE.Vector2(RIM, -h * 0.86), new THREE.Vector2(RIM + 0.03, -h * 0.97)];
  const side = (r: number, y: number) => pts.push(new THREE.Vector2(r, y));
  side(radius - rs - 0.01, -h);
  for (let k = 0; k <= 4; k++) {
    const a = (Math.PI / 2) * (k / 4);
    side(radius - rs + rs * Math.sin(a), -h + rs - rs * Math.cos(a));
  }
  for (let k = 0; k <= 4; k++) {
    const a = (Math.PI / 2) * (k / 4);
    side(radius - rs + rs * Math.cos(a), h - rs + rs * Math.sin(a));
  }
  side(radius - rs - 0.01, h);
  side(RIM + 0.03, h * 0.97);
  side(RIM, h * 0.86);
  const tyre = new THREE.LatheGeometry(pts, 22);
  tyre.rotateX(Math.PI / 2);
  // The inner face, so you can't see through the wheel from the outside.
  const inner = new THREE.CircleGeometry(RIM, 22);
  inner.rotateY(Math.PI);
  inner.translate(0, 0, -h * 0.84);
  return mergeGeometries([tyre.toNonIndexed(), inner.toNonIndexed()]);
}

/** The rim seen from outside (facing +z): its lip and the wheel nut; the disc shows between. */
export function rimGeometry(): THREE.BufferGeometry {
  const lip = new THREE.RingGeometry(RIM - 0.045, RIM + 0.004, 22, 1);
  const nut = new THREE.CircleGeometry(0.045, 6);
  nut.translate(0, 0, 0.012);
  const spokes: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const s = new THREE.PlaneGeometry(0.028, RIM - 0.06);
    s.translate(0, 0.03 + (RIM - 0.06) / 2, 0.006);
    s.rotateZ((2 * Math.PI * k) / 5);
    spokes.push(s);
  }
  return mergeGeometries([lip.toNonIndexed(), nut.toNonIndexed(), ...spokes.map((s) => s.toNonIndexed())]);
}
