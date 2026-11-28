import * as THREE from 'three';
import { MAX_CRUMBS, type Prop, type TrackProps } from '../render/trackProps';

/**
 * The foam brake boards and chicane blocks in 3D (trackProps.ts works out where they are and how
 * they fly). Instanced: one draw call per board number, one for the blocks, one for the foam
 * crumbs (only while there are any). The boards used to be two meshes each.
 */

const LABELS = ['150', '100', '50'];
const CRUMB_COLORS = ['#f4f4f2', '#1d1d1f', '#ff7a1a'];

/** Board faces: the three numbers and a plain back, each a 256x128 cell of one texture. */
function boardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const cell = (k: number) => [(k % 2) * 256, Math.floor(k / 2) * 128] as const;
  LABELS.forEach((label, k) => {
    const [x, y] = cell(k);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, 256, 128);
    // Red foot band and a black frame, like the real foam boards.
    ctx.fillStyle = '#d22b2b';
    ctx.fillRect(x, y + 104, 256, 24);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 8;
    ctx.strokeRect(x + 6, y + 6, 244, 94);
    ctx.fillStyle = '#111111';
    ctx.font = 'bold 82px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 128, y + 56);
  });
  const [bx, by] = cell(3);
  ctx.fillStyle = '#d9d9d6';
  ctx.fillRect(bx, by, 256, 128);
  ctx.fillStyle = '#c4c4c0';
  for (let k = 0; k < 40; k++) ctx.fillRect(bx + ((k * 53) % 250), by + ((k * 31) % 120), 5, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A board box whose front shows cell `k` and every other face the plain foam cell. */
function boardGeometry(k: number, hx: number, hy: number, hz: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const rect = (cellIndex: number, inset = 0) => {
    const u0 = (cellIndex % 2) * 0.5 + inset;
    const v1 = 1 - Math.floor(cellIndex / 2) * 0.5 - inset;
    return [u0, v1 - 0.5 + inset * 2, u0 + 0.5 - inset * 2, v1];
  };
  // Face order: +x, -x, +y, -y, +z (the front, towards the drivers), -z.
  for (let f = 0; f < 6; f++) {
    const [u0, v0, u1, v1] = f === 4 ? rect(k) : rect(3, 0.05);
    const corners = [
      [u0, v1],
      [u1, v1],
      [u0, v0],
      [u1, v0],
    ];
    for (let i = 0; i < 4; i++) uv.setXY(f * 4 + i, corners[i][0], corners[i][1]);
  }
  uv.needsUpdate = true;
  return geo;
}

function blockTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ff7a1a';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 24, 64, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Props3d {
  readonly group = new THREE.Group();
  private readonly boards: THREE.InstancedMesh[] = [];
  private readonly blocks: THREE.InstancedMesh;
  private readonly crumbs: THREE.InstancedMesh;
  private readonly disposables: { dispose(): void }[] = [];
  /** Which mesh and slot each prop is drawn in (pieces get the slots after the props). */
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private placed = false;

  constructor(
    private readonly props: TrackProps,
    private readonly heightAt: (x: number, y: number, index: number | null) => number,
  ) {
    const count = (label: string) => props.props.filter((p) => p.kind === 'board' && p.label === label).length;
    const tex = boardTexture();
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    this.disposables.push(tex, mat);
    const sample = props.props.find((p) => p.kind === 'board');
    LABELS.forEach((label, k) => {
      // Room for its halves too (a board snaps in two in a fast hit).
      const n = count(label) * 2;
      const geo = boardGeometry(k, sample?.hx ?? 1, sample?.hy ?? 0.75, sample?.hz ?? 0.14);
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.boards.push(mesh);
      this.disposables.push(geo);
      this.group.add(mesh);
    });
    const block = props.props.find((p) => p.kind === 'block');
    const blockGeo = new THREE.BoxGeometry((block?.hx ?? 0.45) * 2, (block?.hy ?? 0.45) * 2, (block?.hz ?? 0.45) * 2);
    const blockTex = blockTexture();
    const blockMat = new THREE.MeshLambertMaterial({ map: blockTex });
    this.blocks = new THREE.InstancedMesh(blockGeo, blockMat, Math.max(1, props.props.filter((p) => p.kind === 'block').length));
    this.blocks.count = 0;
    this.blocks.frustumCulled = false;
    const crumbGeo = new THREE.BoxGeometry(1, 0.6, 1);
    const crumbMat = new THREE.MeshLambertMaterial();
    this.crumbs = new THREE.InstancedMesh(crumbGeo, crumbMat, MAX_CRUMBS);
    this.crumbs.count = 0;
    this.crumbs.frustumCulled = false;
    const white = new THREE.Color();
    for (let i = 0; i < MAX_CRUMBS; i++) this.crumbs.setColorAt(i, white.set('#ffffff'));
    this.disposables.push(blockGeo, blockTex, blockMat, crumbGeo, crumbMat);
    this.group.add(this.blocks, this.crumbs);
  }

  /** Move the instances to where the props are now (only when something moved). */
  update(): void {
    if (this.placed && !this.props.moving) return;
    this.placed = true;
    const used = [0, 0, 0];
    let blocks = 0;
    for (const p of this.props.props) {
      if (p.kind === 'block') {
        this.blocks.setMatrixAt(blocks++, this.matrix(p));
        continue;
      }
      const k = LABELS.indexOf(p.label);
      if (k < 0 || used[k] >= this.boards[k].instanceMatrix.count) continue;
      this.boards[k].setMatrixAt(used[k]++, this.matrix(p));
    }
    this.boards.forEach((mesh, k) => {
      mesh.count = used[k];
      mesh.instanceMatrix.needsUpdate = true;
    });
    this.blocks.count = blocks;
    this.blocks.instanceMatrix.needsUpdate = true;
    const crumbs = this.props.crumbs;
    const color = new THREE.Color();
    crumbs.forEach((c, i) => {
      // Shrink away at the end of its life.
      const s = c.size * Math.min(1, c.life * 1.5);
      this.e.set(c.spin, c.spin * 0.7, c.spin * 0.3, 'YXZ');
      this.q.setFromEuler(this.e);
      this.v.set(c.x, this.heightAt(c.x, c.y, null) + c.z, c.y);
      this.m.compose(this.v, this.q, this.sc.set(s, s, s));
      this.crumbs.setMatrixAt(i, this.m);
      this.crumbs.setColorAt(i, color.set(CRUMB_COLORS[c.tone]));
    });
    this.crumbs.count = crumbs.length;
    this.crumbs.instanceMatrix.needsUpdate = true;
    if (this.crumbs.instanceColor) this.crumbs.instanceColor.needsUpdate = true;
  }

  private matrix(p: Prop): THREE.Matrix4 {
    // Sim heading (atan2(ty, tx)) to three.js: the front face (+z) looks back down the road.
    const rotY = Math.atan2(-Math.cos(p.yaw), -Math.sin(p.yaw));
    this.e.set(p.pitch, rotY, p.roll, 'YXZ');
    this.q.setFromEuler(this.e);
    this.v.set(p.x, this.heightAt(p.x, p.y, p.index) + p.z, p.y);
    this.sc.set(p.part, 1, 1);
    return this.m.compose(this.v, this.q, this.sc);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
