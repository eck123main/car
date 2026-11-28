import * as THREE from 'three';
import type { Flora } from '../track/types';
import { palmCrown } from './riviera';

/**
 * Trees as they really grow round each circuit: every track has a `flora` (its region's mix of
 * kinds), and where a tree map from OpenStreetMap exists the woods' leaf type picks between the
 * mix's needle and broadleaved kinds. Each kind is one instanced crown mesh; all trunks share one
 * instanced mesh (a unit cylinder stretched per tree), so a track costs a draw call per kind it
 * uses plus one.
 */

export type TreeKind = 'spruce' | 'scots' | 'umbrella' | 'cypress' | 'poplar' | 'birch' | 'oak' | 'olive' | 'palm' | 'scrub' | 'acacia' | 'eucalyptus' | 'rain';

interface KindDef {
  needle: boolean;
  /** Trunk height and radius (m, before the tree's own scale); 0 = no trunk showing. */
  trunk: number;
  radius: number;
  bark: string;
  /** Crown colour: hue, saturation, lightness, and how far lightness varies. */
  hsl: [number, number, number, number];
  crown: () => THREE.BufferGeometry;
}

/** A low-poly blob: an icosahedron stretched to (sx, sy, sz) times r, centred at height y. */
function blob(r: number, sx: number, sy: number, sz: number, y: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0);
  g.scale(sx, sy, sz);
  g.translate(0, y, 0);
  return g;
}

const KINDS: Record<TreeKind, KindDef> = {
  // Norway spruce, fir, cedar: a tall dark cone to the ground.
  spruce: { needle: true, trunk: 1.5, radius: 0.3, bark: '#4a3a2c', hsl: [0.36, 0.42, 0.17, 0.06], crown: () => { const g = new THREE.ConeGeometry(2.4, 10, 7); g.translate(0, 6.2, 0); return g; } },
  // Scots / black pine: bare orange trunk, crown high up.
  scots: { needle: true, trunk: 9, radius: 0.28, bark: '#8a5a3a', hsl: [0.3, 0.38, 0.2, 0.06], crown: () => blob(2.6, 1, 0.7, 1, 10.5) },
  // Stone (umbrella) pine of the Mediterranean: a flat parasol on a tall trunk.
  umbrella: { needle: true, trunk: 7.5, radius: 0.35, bark: '#6d4c36', hsl: [0.3, 0.4, 0.22, 0.05], crown: () => blob(3.4, 1.55, 0.45, 1.55, 8.8) },
  // Italian cypress: a dark green spindle.
  cypress: { needle: true, trunk: 0.8, radius: 0.2, bark: '#4a3a2c', hsl: [0.33, 0.4, 0.15, 0.04], crown: () => blob(1.25, 1, 4.2, 1, 5.6) },
  // Lombardy poplar: a tall narrow column, lighter.
  poplar: { needle: false, trunk: 2.5, radius: 0.25, bark: '#6b5a48', hsl: [0.24, 0.42, 0.3, 0.06], crown: () => blob(1.7, 1, 3.6, 1, 8.5) },
  // Birch: slim, white trunk, light airy crown.
  birch: { needle: false, trunk: 5, radius: 0.16, bark: '#e8e4da', hsl: [0.22, 0.45, 0.36, 0.08], crown: () => blob(2, 0.9, 1.5, 0.9, 7.6) },
  // Oak, beech, maple, elm, plane: the big round broadleaf.
  oak: { needle: false, trunk: 3, radius: 0.38, bark: '#5a4030', hsl: [0.25, 0.42, 0.27, 0.1], crown: () => blob(3.3, 1.05, 0.9, 1.05, 6) },
  // Olive, holm oak, carob: small, grey-green, rounded.
  olive: { needle: false, trunk: 1.8, radius: 0.3, bark: '#6b5d50', hsl: [0.21, 0.2, 0.36, 0.06], crown: () => blob(2.3, 1.25, 0.8, 1.25, 3.4) },
  palm: { needle: false, trunk: 9, radius: 0.24, bark: '#8a7560', hsl: [0.27, 0.45, 0.27, 0.07], crown: () => palmCrown() },
  // Bushes: gorse, maquis, saltbush, desert shrubs.
  scrub: { needle: false, trunk: 0, radius: 0, bark: '#5a4030', hsl: [0.2, 0.3, 0.3, 0.08], crown: () => blob(1.5, 1.35, 0.6, 1.35, 0.7) },
  // Acacia, ghaf, mesquite, live oak: wide flat top on a short trunk.
  acacia: { needle: false, trunk: 3.6, radius: 0.28, bark: '#5d4a3a', hsl: [0.2, 0.35, 0.3, 0.07], crown: () => blob(3, 1.55, 0.38, 1.55, 4.6) },
  // Eucalyptus: tall pale trunk, open grey-green crown.
  eucalyptus: { needle: false, trunk: 8, radius: 0.32, bark: '#d6cdbd', hsl: [0.25, 0.2, 0.34, 0.07], crown: () => blob(2.8, 0.95, 1.4, 0.95, 11) },
  // Rain tree, banyan, mango: a wide spreading deep green canopy.
  rain: { needle: false, trunk: 5.5, radius: 0.5, bark: '#4d3d30', hsl: [0.31, 0.5, 0.2, 0.06], crown: () => blob(3.8, 1.6, 0.6, 1.6, 7.6) },
};

/** What grows in each region, with weights. */
export const FLORA: Record<Flora, Partial<Record<TreeKind, number>>> = {
  // Britain, northern France, Belgium's lowlands, the US north-east and Midwest, Montreal.
  temperate: { oak: 70, poplar: 8, spruce: 10, birch: 12 },
  // The Ardennes, the Eifel, Styria: spruce forests with beech.
  alpine: { spruce: 65, oak: 25, birch: 10 },
  // Sweden, Quebec's Laurentians: spruce and birch.
  boreal: { spruce: 60, birch: 30, scots: 10 },
  // Sandy lowlands planted with Scots pine (Hockenheim's Hardtwald).
  pine: { scots: 60, oak: 25, birch: 15 },
  // Coastal dunes: marram scrub, planted black pines, a few birches (Zandvoort).
  dunes: { scrub: 55, scots: 35, birch: 10 },
  // Spain, Portugal, southern France, Italy, Monaco, the Black Sea coast.
  mediterranean: { umbrella: 30, cypress: 18, olive: 35, palm: 5, scrub: 12 },
  // The Gulf, Nevada, Arizona: date palms and desert shrubs.
  desert: { palm: 55, acacia: 15, scrub: 30 },
  // Texas, Hungary's dry plain, northern India: live oak, mesquite, acacia, scrub.
  semiarid: { acacia: 40, oak: 25, scrub: 35 },
  // Australia, South Africa's highveld, Mexico City's park.
  eucalyptus: { eucalyptus: 60, oak: 25, palm: 15 },
  // Singapore, Malaysia, Brazil, Miami.
  tropical: { rain: 50, palm: 35, oak: 15 },
  // Japan, Korea, eastern China: cedar, black pine, broadleaf.
  eastasia: { spruce: 35, scots: 25, oak: 40 },
};

export interface TreeSpot {
  x: number;
  y: number;
  z: number;
  kind: TreeKind;
  s: number;
  tone: number;
}

/** A kind from the mix, keeping to needle or broadleaved trees when the map says which. */
export function pickKind(flora: Flora, rnd: () => number, leaf: 'needle' | 'broad' | null = null): TreeKind {
  const mix = Object.entries(FLORA[flora]) as [TreeKind, number][];
  let pool = leaf ? mix.filter(([k]) => KINDS[k].needle === (leaf === 'needle') && k !== 'scrub') : mix;
  if (pool.length === 0) pool = leaf === 'needle' ? [['spruce', 1]] : [['oak', 1]];
  const total = pool.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [k, w] of pool) if ((r -= w) <= 0) return k;
  return pool[pool.length - 1][0];
}

/** The trees as meshes: a crown mesh per kind used, one shared trunk mesh. */
export function treeMeshes(spots: TreeSpot[]): { meshes: THREE.Object3D[]; disposables: { dispose(): void }[] } {
  const meshes: THREE.Object3D[] = [];
  const disposables: { dispose(): void }[] = [];
  if (spots.length === 0) return { meshes, disposables };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const flat = new THREE.MeshLambertMaterial({ flatShading: true });
  const leaves = new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide });
  disposables.push(flat, leaves);
  const byKind = new Map<TreeKind, TreeSpot[]>();
  for (const s of spots) byKind.set(s.kind, [...(byKind.get(s.kind) ?? []), s]);
  for (const [kind, list] of byKind) {
    const def = KINDS[kind];
    const geo = def.crown();
    const mesh = new THREE.InstancedMesh(geo, kind === 'palm' ? leaves : flat, list.length);
    list.forEach((p, i) => {
      e.set(0, p.tone * 6.28, 0);
      q.setFromEuler(e);
      m.compose(v.set(p.x, p.z, p.y), q, sc.set(p.s, p.s * (0.88 + p.tone * 0.24), p.s));
      mesh.setMatrixAt(i, m);
      const [h, s, l, dl] = def.hsl;
      mesh.setColorAt(i, c.setHSL(h + (p.tone - 0.5) * 0.04, s, l + (p.tone - 0.5) * 2 * dl));
    });
    mesh.computeBoundingSphere();
    meshes.push(mesh);
    disposables.push(geo);
  }
  const trunked = spots.filter((p) => KINDS[p.kind].trunk > 0);
  if (trunked.length) {
    const trunk = new THREE.CylinderGeometry(0.7, 1, 1, 5, 1, true);
    trunk.translate(0, 0.5, 0);
    const mesh = new THREE.InstancedMesh(trunk, flat, trunked.length);
    trunked.forEach((p, i) => {
      const def = KINDS[p.kind];
      const height = (def.trunk + 1.2) * p.s * (0.88 + p.tone * 0.24);
      m.compose(v.set(p.x, p.z - 0.4, p.y), q.identity(), sc.set(def.radius * p.s, height, def.radius * p.s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(def.bark));
    });
    mesh.computeBoundingSphere();
    meshes.push(mesh);
    disposables.push(trunk);
  }
  return { meshes, disposables };
}
