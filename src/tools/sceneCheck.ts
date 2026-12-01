/**
 * Dev tool (`npm run dev`, then /scene-check.html, or ?tracks=monza,spa): builds every circuit's
 * 3D world as the game does and looks for scenery standing where cars drive: any part of a
 * landmark, building, stand, tree, marshal post or trackside object between the walls, from
 * 0.2 to 2.5 m over the road (bridges and footbridges higher up are fine). The road, walls and
 * land are left out (`scripts/check-3d.ts` checks the land). Results on the page and in
 * `window.sceneCheck`.
 */
import * as THREE from 'three';
import { Track } from '../track/track';
import { loadTreeMap } from '../track/treeMap';
import { REAL_TRACK_IDS, TRACKS } from '../tracks';
import { savedTrackDef } from '../tracks/drawn';
import { View3D } from '../render3d/view3d';

const out = document.getElementById('out')!;
const params = new URLSearchParams(location.search);
const wanted = params.get('tracks')?.split(',');
/** ?all: list run-off clashes too. */
const all = params.has('all');
const LOW = 0.2;
const HIGH = 2.5;
/** Points this far inside the walls count (m): a wall's own trim and tyre stacks sit on its face. */
const INSET = 1.5;
/** The road and kerbs: anything here is in every car's way. */
const ROAD_MARGIN = 1;

interface Clash {
  x: number;
  y: number;
  h: number;
  lap: number;
  what: string;
  /** On the road or kerbs (else in the run-off). */
  road: boolean;
  /** Offset from the centreline, and the wall on that side (m). */
  d: number;
  wall: number;
}

function check(track: Track, groups: [string, THREE.Object3D][]): Clash[] {
  const clashes: Clash[] = [];
  const seen = new Set<string>();
  const v = new THREE.Vector3();
  const test = (x: number, height: number, z: number, what: string) => {
    // Three.js x, z = the track's x, y.
    const hit = track.query(x, z);
    if (!hit) return;
    const s = hit.sample;
    const side = hit.d >= 0 ? 1 : -1;
    // The wall can step between samples at a tight corner: the nearest of the neighbours' counts.
    let wall = Infinity;
    for (let k = -3; k <= 3; k++) {
      const o = track.samples[(hit.index + k + track.samples.length) % track.samples.length];
      wall = Math.min(wall, side > 0 ? o.wallR : o.wallL);
    }
    const off = Math.abs(hit.d);
    if (off > wall - INSET) return;
    const road = off < s.halfWidth + ROAD_MARGIN;
    // The pit lane and its wall are their own world (garages, crew, boards).
    if (off > s.halfWidth && (s.pit || s.pitWall || s.pitWidth > 0) && side === (track.pit?.side ?? 0)) return;
    // Marshal posts stand in wide run-offs on purpose.
    if (!road && what.startsWith('marshals')) return;
    const surface = track.roadHeight(x, z);
    if (!surface) return;
    const h = height - surface.z;
    if (h < LOW || h > HIGH) return;
    const key = `${what}@${Math.round(hit.s / 5)}@${road}`;
    if (seen.has(key)) return;
    seen.add(key);
    clashes.push({ x, y: z, h, lap: hit.s / track.length, what, road, d: hit.d, wall });
  };
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const [name, group] of groups) {
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.visible) return;
      const pos = o.geometry.getAttribute('position');
      if (!pos) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      const what = `${name}/${o.name || (o instanceof THREE.InstancedMesh ? 'instanced' : 'mesh')}#${o.id} ${pos?.count ?? 0}v ${(mat as THREE.MeshLambertMaterial).color?.getHexString?.() ?? ''}`;
      if (o instanceof THREE.InstancedMesh) {
        // Each copy: its own corners (instanced things are small: trees, palms, people, cars).
        const m = new THREE.Matrix4();
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          m.premultiply(o.matrixWorld);
          for (let k = 0; k < pos.count; k++) {
            v.fromBufferAttribute(pos, k).applyMatrix4(m);
            test(v.x, v.y, v.z, what);
          }
        }
        return;
      }
      // Each triangle, sampled about every metre over its face.
      const index = o.geometry.getIndex();
      const tris = index ? index.count / 3 : pos.count / 3;
      const at = (k: number, t: THREE.Vector3) => t.fromBufferAttribute(pos, index ? index.getX(k) : k).applyMatrix4(o.matrixWorld);
      const col = o.geometry.getAttribute('color');
      const tint = new THREE.Color();
      for (let t = 0; t < tris; t++) {
        const tri = col ? `${what} tri ${tint.fromBufferAttribute(col, index ? index.getX(t * 3) : t * 3).getHexString()}` : what;
        at(t * 3, a);
        at(t * 3 + 1, b);
        at(t * 3 + 2, c);
        const size = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
        const steps = Math.min(40, Math.max(1, Math.ceil(size)));
        for (let i = 0; i <= steps; i++)
          for (let j = 0; i + j <= steps; j++) {
            const u = i / steps;
            const w = j / steps;
            v.copy(a).multiplyScalar(1 - u - w).addScaledVector(b, u).addScaledVector(c, w);
            test(v.x, v.y, v.z, tri);
          }
      }
    });
  }
  return clashes;
}

async function run(): Promise<void> {
  const ids = wanted ?? REAL_TRACK_IDS;
  const report: Record<string, Clash[]> = {};
  const lines: string[] = [];
  for (const id of ids) {
    // Drawn tracks (saved in this browser) too: ?tracks=drawn-...
    const track = new Track(TRACKS[id] ?? savedTrackDef(id)!);
    const trees = await loadTreeMap(track.name, TRACKS);
    const view = new View3D(track, trees);
    const v = view as unknown as Record<string, { group: THREE.Object3D }>;
    const clashes = check(track, [
      ['landmarks', v.landmarks.group],
      ['scenery', v.scenery.group],
      ['marshals', v.marshals.group],
    ]);
    view.dispose();
    report[id] = clashes;
    // Group by mesh and stretch of the lap: how many points, how high at most.
    const groupsOf = new Map<string, { what: string; from: number; to: number; top: number; n: number; x: number; y: number; d: number; wall: number }>();
    for (const k of clashes) {
      const key = `${k.road ? 'ROAD' : 'run-off'} ${k.what}|${Math.round(k.lap * 50)}`;
      const g = groupsOf.get(key) ?? { what: `${k.road ? 'ROAD' : 'run-off'} ${k.what}`, from: k.lap, to: k.lap, top: 0, n: 0, x: k.x, y: k.y, d: k.d, wall: k.wall };
      g.from = Math.min(g.from, k.lap);
      g.to = Math.max(g.to, k.lap);
      g.top = Math.max(g.top, k.h);
      g.n++;
      groupsOf.set(key, g);
    }
    const where = [...groupsOf.values()].filter((g) => all || g.what.startsWith('ROAD')).map((g) => `${g.what} lap ${g.from.toFixed(3)}-${g.to.toFixed(3)} x${g.n} up to ${g.top.toFixed(1)} m (${g.x.toFixed(2)},${g.y.toFixed(2)}) d ${g.d.toFixed(2)} wall ${g.wall.toFixed(2)}`).join('; ');
    const onRoad = clashes.filter((k) => k.road).length;
    lines.push(onRoad ? `<div class="bad">${id}: ON THE ROAD ${onRoad}</div>` : '');
    lines.push(clashes.length ? `<div class="bad">${id}: ${clashes.length} - ${where}</div>` : `<div class="ok">${id}: clear</div>`);
    out.innerHTML = lines.join('');
    console.log(`[sceneCheck] ${id}: road ${onRoad}, run-off ${clashes.length - onRoad}${where ? ' | ' + where : ''}`);
    await new Promise((r) => setTimeout(r, 0));
  }
  const bad = Object.values(report).filter((c) => c.some((k) => k.road)).length;
  lines.push(`<p>${bad ? `${bad} tracks with scenery on the road` : 'all clear'}</p>`);
  out.innerHTML = lines.join('');
  console.log(`[sceneCheck] done: ${bad} bad`);
  (window as unknown as { sceneCheck: unknown }).sceneCheck = report;
}
void run();
