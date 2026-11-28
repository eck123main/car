import * as THREE from 'three';
import type { RivieraKit } from './riviera';

/**
 * Landmarks for circuits out in the country, placed by share of the lap like the rest: a village
 * of houses with pitched roofs round a church (`village`), wind turbines with turning rotors
 * (`turbines`) and a castle on a hill (`castle`, the Nürburg). Houses, church and castle go into
 * the landmarks' merged mesh; turbines are two instanced meshes (towers, rotors), and only the
 * rotors' matrices are touched each frame (a dozen at most). Looks only.
 */

type V3 = [number, number, number];

const WALLS = ['#efe6d4', '#e8dcc2', '#f3efe6', '#dccbb0', '#e9d3b8', '#cfc4b4', '#f0e2cc', '#d9b99b'];
const ROOFS = ['#9c3b26', '#7f2f22', '#5b4a44', '#8a4b2f', '#46413f', '#a8503a'];
const STONE = ['#8d8478', '#7e766b', '#958b7d'];

export class Countryside {
  private readonly turbines: { x: number; y: number; z: number; h: number; yaw: number; phase: number; speed: number }[] = [];
  private rotors: THREE.InstancedMesh | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly pos = new THREE.Vector3();

  constructor(private readonly k: RivieraKit) {}

  /** A frame on the ground at (x, y): o and a are two unit directions across it. */
  private frame(x: number, y: number, angle: number) {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const k = this.k;
    return (u: number, v: number, h: number, ground?: number): V3 => {
      const px = x + ca * u - sa * v, py = y + sa * u + ca * v;
      return [px, (ground ?? k.groundAt(px, py)) + h, py];
    };
  }

  /** A house: walls, a gabled roof along u, a chimney; `g` = the ground under it. */
  private house(x: number, y: number, angle: number, w: number, d: number, h: number, wall: string, roof: string): void {
    const g = this.lowGround(x, y, Math.max(w, d) / 2);
    const p = this.frame(x, y, angle);
    const q = this.k.solid;
    const P = (u: number, v: number, z: number) => p(u, v, z, g);
    q.box([P(-w / 2, -d / 2, -1), P(w / 2, -d / 2, -1), P(w / 2, d / 2, -1), P(-w / 2, d / 2, -1)], [P(-w / 2, -d / 2, h), P(w / 2, -d / 2, h), P(w / 2, d / 2, h), P(-w / 2, d / 2, h)], wall);
    // Roof: overhanging eaves up to a ridge along u.
    const e = 0.4;
    const ridge = h + d * 0.45;
    q.box(
      [P(-w / 2 - e, -d / 2 - e, h - 0.1), P(w / 2 + e, -d / 2 - e, h - 0.1), P(w / 2 + e, d / 2 + e, h - 0.1), P(-w / 2 - e, d / 2 + e, h - 0.1)],
      [P(-w / 2 - e, 0, ridge), P(w / 2 + e, 0, ridge), P(w / 2 + e, 0, ridge), P(-w / 2 - e, 0, ridge)],
      roof,
    );
    // Windows on the long sides, a door.
    const win = '#3a434c';
    for (let u = -w / 2 + 1.6; u < w / 2 - 1; u += 2.6) {
      for (const side of [-1, 1]) {
        const v = side * (d / 2 + 0.03);
        q.quad(P(u, v, h * 0.55), P(u + 1, v, h * 0.55), P(u + 1, v, h * 0.85), P(u, v, h * 0.85), win);
        if (h > 5) q.quad(P(u, v, h * 0.18), P(u + 1, v, h * 0.18), P(u + 1, v, h * 0.4), P(u, v, h * 0.4), win);
      }
    }
    q.quad(P(-0.6, -d / 2 - 0.03, 0), P(0.6, -d / 2 - 0.03, 0), P(0.6, -d / 2 - 0.03, 2.1), P(-0.6, -d / 2 - 0.03, 2.1), '#5a3a26');
    const cu = w * 0.25;
    q.box([P(cu, 0.6, h), P(cu + 0.7, 0.6, h), P(cu + 0.7, 1.3, h), P(cu, 1.3, h)], [P(cu, 0.6, ridge + 0.6), P(cu + 0.7, 0.6, ridge + 0.6), P(cu + 0.7, 1.3, ridge + 0.6), P(cu, 1.3, ridge + 0.6)], '#7a5a4a');
  }

  /** The lowest ground under a footprint, so nothing floats on a slope. */
  private lowGround(x: number, y: number, r: number): number {
    const k = this.k;
    let g = k.groundAt(x, y);
    for (let a = 0; a < 4; a++) g = Math.min(g, k.groundAt(x + Math.cos(a * 1.57) * r, y + Math.sin(a * 1.57) * r));
    return g;
  }

  /** Can something of radius r stand here: clear of the track and other landmarks. */
  private free(x: number, y: number, r: number): boolean {
    return this.k.clear(x, y, r + 2) && !this.k.blocked(x, y, r);
  }

  /** A village: houses round a church with a tall spire, gardens, a few trees' worth of room. */
  addVillage(f: number, side: number, gap: number, size: number): void {
    const k = this.k;
    const s = k.sample(f);
    const c = k.spot(s, side, gap, size);
    if (!c) return;
    const angle = Math.atan2(s.ty, s.tx) + (k.rnd() - 0.5) * 0.6;
    // The church in the middle: nave, tower, spire.
    {
      const g = this.lowGround(c[0], c[2], 10);
      const p = this.frame(c[0], c[2], angle);
      const P = (u: number, v: number, z: number) => p(u, v, z, g);
      const q = k.solid;
      const wall = '#efe9dc';
      q.box([P(-9, -4.5, -1), P(9, -4.5, -1), P(9, 4.5, -1), P(-9, 4.5, -1)], [P(-9, -4.5, 9), P(9, -4.5, 9), P(9, 4.5, 9), P(-9, 4.5, 9)], wall);
      q.box([P(-9.3, -4.8, 8.9), P(9.3, -4.8, 8.9), P(9.3, 4.8, 8.9), P(-9.3, 4.8, 8.9)], [P(-9.3, 0, 13), P(9.3, 0, 13), P(9.3, 0, 13), P(-9.3, 0, 13)], '#4f4a48');
      for (let u = -6; u <= 6; u += 3) for (const v of [-4.53, 4.53]) q.quad(P(u - 0.5, v, 3), P(u + 0.5, v, 3), P(u + 0.5, v, 7), P(u - 0.5, v, 7), '#4a5a72');
      q.box([P(9, -2.6, -1), P(14.2, -2.6, -1), P(14.2, 2.6, -1), P(9, 2.6, -1)], [P(9, -2.6, 22), P(14.2, -2.6, 22), P(14.2, 2.6, 22), P(9, 2.6, 22)], wall);
      for (const v of [-2.63, 2.63]) q.quad(P(10.9, v, 17), P(12.3, v, 17), P(12.3, v, 20), P(10.9, v, 20), '#2a2a2a');
      q.quad(P(10.6, -2.63, 13.2), P(12.6, -2.63, 13.2), P(12.6, -2.63, 15.2), P(10.6, -2.63, 15.2), '#f4f1e8');
      q.box([P(8.8, -2.8, 22), P(14.4, -2.8, 22), P(14.4, 2.8, 22), P(8.8, 2.8, 22)], [P(11.6, 0, 33), P(11.6, 0, 33), P(11.6, 0, 33), P(11.6, 0, 33)], '#3f5c56');
      q.box([P(11.5, -0.06, 33), P(11.7, -0.06, 33), P(11.7, 0.06, 33), P(11.5, 0.06, 33)], [P(11.5, -0.06, 35.5), P(11.7, -0.06, 35.5), P(11.7, 0.06, 35.5), P(11.5, 0.06, 35.5)], '#c9a548');
    }
    // Houses round it, facing the lanes (along or across the church's line).
    const count = Math.round(size * 0.7);
    for (let i = 0; i < count; i++) {
      const r = 16 + Math.sqrt(k.rnd()) * (size - 10);
      const a = k.rnd() * Math.PI * 2;
      const x = c[0] + Math.cos(a) * r, y = c[2] + Math.sin(a) * r;
      const w = 7 + k.rnd() * 6, d = 6 + k.rnd() * 3;
      if (!this.free(x, y, w * 0.6)) continue;
      const h = k.rnd() < 0.6 ? 3.2 : 5.8;
      this.house(x, y, angle + (k.rnd() < 0.5 ? 0 : Math.PI / 2) + (k.rnd() - 0.5) * 0.2, w, d, h, WALLS[Math.floor(k.rnd() * WALLS.length)], ROOFS[Math.floor(k.rnd() * ROOFS.length)]);
      k.keep(x, y, w * 0.6);
    }
    // The whole village is clear of forest (after the houses, which check what is already kept).
    k.keep(c[0], c[2], size);
  }

  /** A row of wind turbines on the skyline, `gap` m out, `size` = hub height. */
  addTurbines(from: number, to: number, side: number, gap: number, size: number): void {
    const k = this.k;
    const idx = k.range(from, to);
    const step = Math.max(1, Math.round(size * 1.6 / 2));
    for (let j = 0; j < idx.length && this.turbines.length < 14; j += step) {
      const s = k.ss[idx[j]];
      const off = k.wall(s, side) + gap + k.rnd() * size;
      const x = s.x + s.nx * side * off, y = s.y + s.ny * side * off;
      if (!this.free(x, y, size * 0.5)) continue;
      this.turbines.push({ x, y, z: k.groundAt(x, y) - 0.5, h: size * (0.9 + k.rnd() * 0.2), yaw: 0.7, phase: k.rnd() * 6.3, speed: 0.9 + k.rnd() * 0.4 });
      k.keep(x, y, 6);
    }
  }

  /** A castle ruin on a hill: curtain wall with towers round a tall square keep, flag on top. */
  addCastle(f: number, side: number, gap: number, size: number): void {
    const k = this.k;
    const s = k.sample(f);
    const c = k.spot(s, side, gap, size);
    if (!c) return;
    const q = k.solid;
    const g = this.lowGround(c[0], c[2], size * 0.6);
    const p = this.frame(c[0], c[2], Math.atan2(s.ty, s.tx));
    const P = (u: number, v: number, z: number) => p(u, v, z, g);
    const box = (u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, col: string, taper = 0) =>
      q.box([P(u0, v0, z0), P(u1, v0, z0), P(u1, v1, z0), P(u0, v1, z0)], [P(u0 + taper, v0 + taper, z1), P(u1 - taper, v0 + taper, z1), P(u1 - taper, v1 - taper, z1), P(u0 + taper, v1 - taper, z1)], col);
    const R = size * 0.45;
    // The hill it stands on, grassy, then rock.
    const hill = size * 0.25;
    box(-R * 1.6, R * 1.6, -R * 1.3, R * 1.3, -2, hill * 0.55, '#5f7d40', R * 0.35);
    box(-R * 1.15, R * 1.15, -R * 0.95, R * 0.95, hill * 0.5, hill, '#6c7a4a', R * 0.15);
    const z = hill;
    const stone = () => STONE[Math.floor(k.rnd() * STONE.length)];
    // Curtain walls with battlements, a corner tower at each end.
    const W = R * 0.85, D = R * 0.65, t = 1.4, wh = 7;
    const walls: [number, number, number, number][] = [[-W, W, -D, -D + t], [-W, W, D - t, D], [-W, -W + t, -D, D], [W - t, W, -D, D]];
    for (const [u0, u1, v0, v1] of walls) {
      box(u0, u1, v0, v1, z - 2, z + wh, stone());
      const long = u1 - u0 > v1 - v0;
      const len = long ? u1 - u0 : v1 - v0;
      for (let m = 0.5; m < len - 0.5; m += 2) {
        if (long) box(u0 + m, u0 + m + 1, v0, v1, z + wh, z + wh + 1, stone());
        else box(u0, u1, v0 + m, v0 + m + 1, z + wh, z + wh + 1, stone());
      }
    }
    for (const [u, v] of [[-W, -D], [W, -D], [-W, D], [W, D]]) {
      box(u - 2.6, u + 2.6, v - 2.6, v + 2.6, z - 2, z + wh + 5, stone());
      box(u - 2.9, u + 2.9, v - 2.9, v + 2.9, z + wh + 5, z + wh + 6.2, stone());
    }
    // The keep: tall, round-ish (octagon of boxes is too many; a square with a cap does).
    box(-4.5, 4.5, -4.5, 4.5, z - 2, z + 26, '#a09585');
    box(-5, 5, -5, 5, z + 26, z + 27.5, '#8d8478');
    for (const [u, v] of [[-4.5, -4.5], [3.5, -4.5], [-4.5, 3.5], [3.5, 3.5], [-0.5, -4.5], [-0.5, 3.5], [-4.5, -0.5], [3.5, -0.5]]) box(u, u + 1, v, v + 1, z + 27.5, z + 28.8, '#8d8478');
    for (const zz of [8, 14, 20]) q.quad(P(-0.5, -4.53, z + zz), P(0.5, -4.53, z + zz), P(0.5, -4.53, z + zz + 2), P(-0.5, -4.53, z + zz + 2), '#2a2622');
    box(-0.08, 0.08, -0.08, 0.08, z + 27.5, z + 33, '#9aa1a8');
    q.quad(P(0, 0, z + 33), P(3, 0, z + 33), P(3, 0, z + 31.6), P(0, 0, z + 31.6), '#202020');
    q.quad(P(0, 0, z + 31.6), P(3, 0, z + 31.6), P(3, 0, z + 30.9), P(0, 0, z + 30.9), '#d0101c');
    q.quad(P(0, 0, z + 30.9), P(3, 0, z + 30.9), P(3, 0, z + 30.2), P(0, 0, z + 30.2), '#f2c200');
    // A hall inside the walls.
    box(-W + 3, -W * 0.2, D * 0.1, D - 3, z, z + 9, '#b3a895');
    box(-W + 2.8, -W * 0.2 + 0.2, D * 0.1 - 0.2, D - 2.8, z + 9, z + 12, '#6b4a3a', 2);
    k.keep(c[0], c[2], R * 1.6);
  }

  build(): void {
    const k = this.k;
    if (this.turbines.length === 0) return;
    const n = this.turbines.length;
    const tower = new THREE.CylinderGeometry(0.9, 1.7, 1, 8);
    tower.translate(0, 0.5, 0);
    const towerMat = new THREE.MeshLambertMaterial({ color: '#f2f3f4' });
    const towers = new THREE.InstancedMesh(tower, towerMat, n);
    // Rotor: a nacelle and three blades round +z, built for a 1 m hub height scale.
    const rotor = rotorGeometry();
    const rotorMat = new THREE.MeshLambertMaterial({ color: '#f4f5f6', side: THREE.DoubleSide });
    this.rotors = new THREE.InstancedMesh(rotor, rotorMat, n);
    this.turbines.forEach((t, i) => {
      this.m.compose(this.pos.set(t.x, t.z, t.y), this.q.identity(), new THREE.Vector3(t.h / 60, t.h, t.h / 60));
      towers.setMatrixAt(i, this.m);
    });
    towers.computeBoundingSphere();
    k.add(towers, tower, towerMat);
    this.update(0);
    this.rotors.computeBoundingSphere();
    k.add(this.rotors, rotor, rotorMat);
  }

  /** Turn the rotors. */
  update(time: number): void {
    const r = this.rotors;
    if (!r) return;
    this.turbines.forEach((t, i) => {
      this.e.set(0, t.yaw, t.phase + time * t.speed, 'YXZ');
      this.q.setFromEuler(this.e);
      const sc = t.h / 60;
      this.m.compose(this.pos.set(t.x, t.z + t.h, t.y), this.q, this.one.set(sc, sc, sc));
      r.setMatrixAt(i, this.m);
    });
    r.instanceMatrix.needsUpdate = true;
  }
}

/** A nacelle and three blades turning round z, sized for a 60 m tower (scaled per turbine). */
function rotorGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  // Nacelle: a box behind the hub.
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
    quad([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
  };
  box(-1.4, 1.4, -1.4, 1.6, -7, 1);
  box(-0.9, 0.9, -0.9, 0.9, 1, 2.6);
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const pt = (r: number, w: number): V3 => [c * r - s * w, s * r + c * w, 2];
    quad(pt(0.6, -1.1), pt(28, -0.35), pt(28, 0.25), pt(0.6, 0.9));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
