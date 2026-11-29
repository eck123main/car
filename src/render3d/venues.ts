import * as THREE from 'three';
import type { RivieraKit } from './riviera';
import type { V3 } from './carModel';

/**
 * Real buildings next to some circuits, each placed where it really stands (positions from its
 * latitude and longitude with `scripts/geo-landmark.ts`): Miami's football stadium the track loops
 * round, Montreal's geodesic Biosphère on Île Sainte-Hélène, Yas Island's huge red theme-park
 * roof. Plain shapes in the shared merged mesh; the dome's lattice is one extra line mesh.
 */
export class Venues {
  constructor(private readonly k: RivieraKit) {}

  /**
   * An open football bowl with a canopy ring held up by four corner masts (Miami): `size` is the
   * long half-length; the long side follows the track beside it.
   */
  addArena(f: number, side: number, gap: number, size: number): void {
    const k = this.k;
    const s = k.sample(f);
    const a = size, b = size * 0.82;
    const c = k.spot(s, side, gap, b);
    if (!c) return;
    const g = k.groundAt(c[0], c[2]);
    const ux = s.tx, uy = s.ty, vx = s.nx, vy = s.ny;
    const P = (t: number, r: number, h: number): V3 => {
      const x = Math.cos(t) * a * r, y = Math.sin(t) * b * r;
      return [c[0] + ux * x + vx * y, g + h, c[2] + uy * x + vy * y];
    };
    const N = 40;
    const q = k.solid;
    for (let i = 0; i < N; i++) {
      const t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2;
      // Outside wall, concourse bands, seats sloping down to the field, the pitch.
      q.quad(P(t0, 1, -1), P(t1, 1, -1), P(t1, 1, 24), P(t0, 1, 24), i % 2 ? '#d8d6cf' : '#c9c7bf');
      q.quad(P(t0, 1, 24), P(t1, 1, 24), P(t1, 0.98, 26), P(t0, 0.98, 26), '#8e9399');
      q.quad(P(t0, 0.98, 26), P(t1, 0.98, 26), P(t1, 0.8, 14), P(t0, 0.8, 14), '#2c8f93');
      q.quad(P(t0, 0.8, 14), P(t1, 0.8, 14), P(t1, 0.78, 12.5), P(t0, 0.78, 12.5), '#6f747a');
      q.quad(P(t0, 0.78, 12.5), P(t1, 0.78, 12.5), P(t1, 0.62, 1.5), P(t0, 0.62, 1.5), '#e07a2c');
      q.quad(P(t0, 0.62, 0.3), P(t1, 0.62, 0.3), P(t1, 0, 0.3), P(t0, 0, 0.3), '#3f8f3a', true);
      // The canopy over the seats.
      q.quad(P(t0, 1.04, 38), P(t1, 1.04, 38), P(t1, 0.74, 36), P(t0, 0.74, 36), k.night ? '#e9eef2' : '#f2f4f5', true);
    }
    // Field markings: a lighter band down the middle.
    const fw = 0.62 * a * 0.9, fh = 0.62 * b * 0.55;
    const F = (x: number, y: number): V3 => [c[0] + ux * x + vx * y, g + 0.35, c[2] + uy * x + vy * y];
    q.quad(F(-fw, -fh), F(fw, -fh), F(fw, fh), F(-fw, fh), '#4fa346', true);
    // Corner masts holding the canopy.
    for (const t of [0.7, Math.PI - 0.7, Math.PI + 0.7, -0.7]) {
      const m = P(t, 1.08, 0);
      const w = 1.6;
      const at = (dx: number, dz: number, h: number): V3 => [m[0] + dx, g + h, m[2] + dz];
      q.box([at(-w, -w, -1), at(w, -w, -1), at(w, w, -1), at(-w, w, -1)], [at(-w, -w, 58), at(w, -w, 58), at(w, w, 58), at(-w, w, 58)], '#e4e6e8');
    }
    k.keep(c[0], c[2], a + 8);
  }

  /**
   * A geodesic sphere of steel struts over a see-through skin, sunk into the ground to three
   * quarters of its height (the Biosphère): `size` = radius.
   */
  addDome(f: number, side: number, gap: number, size: number): void {
    const k = this.k;
    const s = k.sample(f);
    const c = k.spot(s, side, gap, size);
    if (!c) return;
    const y = k.groundAt(c[0], c[2]) + size * 0.62;
    const skin = new THREE.IcosahedronGeometry(size * 0.985, 3);
    const skinMat = new THREE.MeshLambertMaterial({ color: k.night ? '#3d5670' : '#b9cfdc', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    const lattice = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(size, 3));
    const latticeMat = new THREE.LineBasicMaterial({ color: k.night ? '#9fb3c4' : '#e9edf0' });
    const sk = new THREE.Mesh(skin, skinMat);
    const lt = new THREE.LineSegments(lattice, latticeMat);
    for (const o of [sk, lt]) o.position.set(c[0], y, c[2]);
    k.add(lt, lattice, latticeMat);
    k.add(sk, skin, skinMat);
    k.keep(c[0], c[2], size + 6);
  }

  /**
   * A huge low red roof swelling to a glass funnel in the middle, three-lobed like a car seen from
   * above (Yas Island's theme park): `size` = radius.
   */
  addRoof(f: number, side: number, gap: number, size: number): void {
    const k = this.k;
    const s = k.sample(f);
    const c = k.spot(s, side, gap, size);
    if (!c) return;
    const g = k.groundAt(c[0], c[2]);
    const H = 42;
    const turn = Math.atan2(s.ty, s.tx);
    const P = (t: number, rho: number): V3 => {
      const r = size * (1 + 0.16 * Math.cos(3 * t)) * rho;
      const h = rho >= 1 ? 6 : 8 + (H - 8) * Math.pow(1 - rho * rho, 0.7);
      return [c[0] + Math.cos(t + turn) * r, g + h, c[2] + Math.sin(t + turn) * r];
    };
    const q = k.solid;
    const N = 48;
    const R = [0.14, 0.3, 0.48, 0.64, 0.78, 0.9, 0.97, 1];
    for (let i = 0; i < N; i++) {
      const t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2;
      for (let j = 0; j + 1 < R.length; j++) {
        q.quad(P(t0, R[j]), P(t1, R[j]), P(t1, R[j + 1]), P(t0, R[j + 1]), j % 2 ? '#c41a1f' : '#b5151b', true);
      }
      // Glass walls under the roof's edge.
      const e0 = P(t0, 1), e1 = P(t1, 1);
      q.quad([e0[0], g - 1, e0[2]], [e1[0], g - 1, e1[2]], e1, e0, k.night ? '#ffd9a0' : '#5d7f96');
      // The glass funnel in the middle, down to the ground.
      const f0 = P(t0, R[0]), f1 = P(t1, R[0]);
      const b0: V3 = [c[0] + (f0[0] - c[0]) * 0.4, g, c[2] + (f0[2] - c[2]) * 0.4];
      const b1: V3 = [c[0] + (f1[0] - c[0]) * 0.4, g, c[2] + (f1[2] - c[2]) * 0.4];
      q.quad(f0, f1, b1, b0, k.night ? '#bfe4ff' : '#8fb4c9');
    }
    k.keep(c[0], c[2], size * 1.16 + 6);
  }
}
