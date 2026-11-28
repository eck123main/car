import { KERB_WIDTH, type Track, type TrackSample } from '../track/track';

/**
 * Foam trackside props a car can smash through: the 150 / 100 / 50 m brake boards before the big
 * braking zones and the orange foam blocks on the inside of chicanes. Looks only: the physics never
 * sees them, so a car loses nothing hitting one (like a real foam board). Each machine works the
 * flying boards out for itself from the cars it shows, so 2D and 3D agree on one screen.
 * Pure data (no DOM / three.js): `drawProps` (2D) and `Props3d` (3D) draw it.
 */

export type PropKind = 'board' | 'block';

export interface Prop {
  kind: PropKind;
  /** Board number (150 / 100 / 50); empty for blocks. */
  label: string;
  /** Where it stands, and the direction of travel there (it faces the drivers). */
  homeX: number;
  homeY: number;
  homeYaw: number;
  /** Now: position (z = centre height above the ground), velocity and turn. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  wYaw: number;
  wPitch: number;
  wRoll: number;
  state: 'up' | 'flying' | 'down';
  /** Seconds lying on the ground (marshals stand it back up after a while). */
  downFor: number;
  /** Half size: across, up, thick (m). */
  hx: number;
  hy: number;
  hz: number;
  /** Width share left (a board snapped in two is two half boards). */
  part: number;
  /** A piece broken off another prop: gone when that one is stood back up. */
  piece: boolean;
  /** Flew over the barriers: it lies out there, walls no longer hold it. */
  over: boolean;
  /** Track sample it stands by (for walls). */
  index: number;
}

/** A crumb of foam off a smashed prop. */
export interface Crumb {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  life: number;
  size: number;
  /** 0 white, 1 black, 2 orange. */
  tone: number;
}

export interface PropCar {
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
}

const BOARD = { hx: 1, hy: 0.75, hz: 0.14 };
const BLOCK = { hx: 0.45, hy: 0.45, hz: 0.45 };
const GRAVITY = 9.81;
/** Foam is light: the air slows it hard (1/s). */
const AIR_DRAG = 0.3;
const SLIDE = 9;
/** Above this (m, its lowest corner) a prop clears the barriers and lands beyond them. */
const WALL_TOP = 1.2;
/** Car half length / width (m) for hits. */
const CAR_HALF_LENGTH = 2.8;
const CAR_HALF_WIDTH = 1;
/** Closing speed that knocks a prop over, and the speed that snaps a board in two (m/s). */
const KNOCK_SPEED = 2;
const SNAP_SPEED = 32;
/** Lying this long with no car near, it's stood back up (s). */
const RESPAWN_AFTER = 18;
const RESPAWN_CLEAR = 70;
export const MAX_CRUMBS = 90;
const MAX_CHICANES = 5;
/** Corners at least this tight (1/m), one way then the other, make a chicane. */
const CHICANE_CURVE = 1 / 60;

export class TrackProps {
  readonly props: Prop[] = [];
  readonly crumbs: Crumb[] = [];
  /** Hits so far (a sound can follow it). */
  hits = 0;
  /** Speed and place of the last hit (m/s, m). */
  lastHitSpeed = 0;
  lastHitX = 0;
  lastHitY = 0;
  /** Something moved since the last frame (3D only re-uploads then). */
  moving = false;
  private seed = 1;

  constructor(private readonly track: Track) {
    for (const b of findBrakeBoards(track)) this.props.push(newProp('board', b.label, b.x, b.y, Math.atan2(b.ty, b.tx), b.index));
    for (const k of findChicaneBlocks(track)) this.props.push(newProp('block', '', k.x, k.y, k.yaw, k.index));
  }

  /** Everything back where it stood (a new race). */
  reset(): void {
    for (let i = this.props.length - 1; i >= 0; i--) if (this.props[i].piece) this.props.splice(i, 1);
    for (const p of this.props) standUp(p);
    this.crumbs.length = 0;
    this.moving = true;
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  update(cars: readonly PropCar[], dt: number): void {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    let moving = this.crumbs.length > 0;
    for (const car of cars) this.hitTest(car);
    for (const p of this.props) {
      if (p.state === 'flying') {
        this.fly(p, dt);
        moving = true;
      } else if (p.state === 'down') {
        p.downFor += dt;
        if (p.downFor > RESPAWN_AFTER && !p.piece && cars.every((c) => Math.hypot(c.x - p.homeX, c.y - p.homeY) > RESPAWN_CLEAR)) {
          // Its broken-off piece goes with it.
          for (let i = this.props.length - 1; i >= 0; i--) {
            const q = this.props[i];
            if (q.piece && q.homeX === p.homeX && q.homeY === p.homeY) this.props.splice(i, 1);
          }
          standUp(p);
          moving = true;
        }
      }
    }
    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.crumbs.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-1.6 * dt);
      c.vx *= drag;
      c.vy *= drag;
      c.vz -= GRAVITY * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.spin += dt * 9;
      if (c.z < c.size / 2) {
        c.z = c.size / 2;
        c.vz = Math.abs(c.vz) > 1.5 ? -c.vz * 0.3 : 0;
        const f = Math.exp(-6 * dt);
        c.vx *= f;
        c.vy *= f;
      }
    }
    this.moving = moving;
  }

  private hitTest(car: PropCar): void {
    const cos = Math.cos(car.heading);
    const sin = Math.sin(car.heading);
    for (const p of this.props) {
      const dx = p.x - car.x;
      const dy = p.y - car.y;
      if (dx * dx + dy * dy > 16 || p.z > 2.2) continue;
      const along = dx * cos + dy * sin;
      const across = -dx * sin + dy * cos;
      const reach = Math.max(p.hx * p.part, p.hz);
      if (Math.abs(along) > CAR_HALF_LENGTH + 0.2 || Math.abs(across) > CAR_HALF_WIDTH + reach) continue;
      // How fast the car is going into it.
      const rvx = car.vx - p.vx;
      const rvy = car.vy - p.vy;
      const closing = (rvx * dx + rvy * dy) / (Math.hypot(dx, dy) || 1);
      const speed = Math.hypot(car.vx, car.vy);
      if (speed < KNOCK_SPEED || closing < KNOCK_SPEED * 0.5) continue;
      this.knock(p, car, speed, Math.sign(across) || 1, cos, sin);
    }
  }

  /** A car hits a prop: it's thrown off ahead of the car, tumbling, and sheds foam. */
  private knock(p: Prop, car: PropCar, speed: number, side: number, cos: number, sin: number): void {
    const wasUp = p.state === 'up';
    // Light foam leaves faster than the car, glancing off to the side it was on.
    const push = wasUp ? 1.4 + this.rnd() * 0.35 : 1;
    const outward = (1.5 + speed * 0.12) * side;
    p.vx = car.vx * push - sin * outward;
    p.vy = car.vy * push + cos * outward;
    p.vz = Math.max(p.vz, Math.min(12, 2.5 + speed * 0.12 + this.rnd() * 2.5));
    p.wPitch = -(5 + speed * 0.32) * (0.7 + this.rnd() * 0.6);
    p.wYaw = (this.rnd() - 0.5) * (4 + speed * 0.25);
    p.wRoll = (this.rnd() - 0.5) * (3 + speed * 0.15);
    p.state = 'flying';
    p.downFor = 0;
    if (wasUp) {
      this.hits++;
      this.lastHitSpeed = speed;
      this.lastHitX = p.x;
      this.lastHitY = p.y;
    }
    // A fast hit snaps a board in two: the halves fly apart.
    if (wasUp && p.kind === 'board' && speed > SNAP_SPEED && p.part === 1) {
      p.part = 0.5;
      const half: Prop = { ...p, piece: true };
      const ax = -sin * p.hx * 0.5;
      const ay = cos * p.hx * 0.5;
      p.x += ax;
      p.y += ay;
      half.x -= ax;
      half.y -= ay;
      half.vx = car.vx * (1 + this.rnd() * 0.3) + sin * outward;
      half.vy = car.vy * (1 + this.rnd() * 0.3) - cos * outward;
      half.wPitch *= -0.8;
      half.wYaw = -p.wYaw * 1.3;
      half.wRoll = -p.wRoll;
      this.props.push(half);
    }
    if (!wasUp) return;
    const n = Math.min(MAX_CRUMBS - this.crumbs.length, Math.round(4 + speed * 0.25));
    for (let k = 0; k < n; k++) {
      const spread = 2 + speed * 0.15;
      this.crumbs.push({
        x: p.x + (this.rnd() - 0.5) * p.hx * 2,
        y: p.y + (this.rnd() - 0.5) * p.hx * 2,
        z: 0.3 + this.rnd() * 1.2,
        vx: car.vx * (0.7 + this.rnd() * 0.9) + (this.rnd() - 0.5) * spread,
        vy: car.vy * (0.7 + this.rnd() * 0.9) + (this.rnd() - 0.5) * spread,
        vz: 2 + this.rnd() * (3 + speed * 0.08),
        spin: this.rnd() * 6,
        life: 2.5 + this.rnd() * 3,
        size: 0.07 + this.rnd() * 0.16,
        tone: p.kind === 'block' ? (this.rnd() < 0.7 ? 2 : 0) : this.rnd() < 0.75 ? 0 : 1,
      });
    }
  }

  private fly(p: Prop, dt: number): void {
    const drag = Math.exp(-AIR_DRAG * dt);
    p.vx *= drag;
    p.vy *= drag;
    p.vz -= GRAVITY * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.yaw += p.wYaw * dt;
    p.pitch += p.wPitch * dt;
    p.roll += p.wRoll * dt;
    this.keepInside(p);
    const low = lowest(p);
    if (p.z > low) return;
    // On the ground: bounce, then slide and settle flat.
    p.z = low;
    if (p.vz < -2) {
      p.vz = -p.vz * 0.32;
      p.vx *= 0.85;
      p.vy *= 0.85;
      p.wPitch *= -0.55;
      p.wYaw *= 0.6;
      p.wRoll *= 0.5;
      return;
    }
    p.vz = 0;
    const v = Math.hypot(p.vx, p.vy);
    const slow = Math.max(0, v - SLIDE * dt);
    p.vx *= v > 0 ? slow / v : 0;
    p.vy *= v > 0 ? slow / v : 0;
    const spinDrop = Math.exp(-7 * dt);
    p.wYaw *= spinDrop;
    p.wPitch = 0;
    p.wRoll = 0;
    // Topple flat: onto its face or back, whichever is nearer (a block lands on any side).
    const ease = Math.min(1, dt * 8);
    const flat = p.kind === 'block' ? Math.round(p.pitch / (Math.PI / 2)) * (Math.PI / 2) : nearestFlat(p.pitch);
    p.pitch += (flat - p.pitch) * ease;
    p.roll += (Math.round(p.roll / Math.PI) * Math.PI - p.roll) * ease;
    p.z = lowest(p);
    if (slow < 0.15 && Math.abs(flat - p.pitch) < 0.02 && Math.abs(p.wYaw) < 0.2) {
      p.state = 'down';
      p.vx = p.vy = p.vz = 0;
      p.wYaw = 0;
    }
  }

  /** Walls stop it (it bounces back off them). */
  private keepInside(p: Prop): void {
    const hit = this.track.query(p.x, p.y, p.index);
    if (!hit) return;
    p.index = hit.index;
    const s = hit.sample;
    const wall = (hit.d >= 0 ? s.wallR : s.wallL) - p.hz - 0.2;
    if (Math.abs(hit.d) <= wall) return;
    // High enough, it sails over the barrier.
    if (p.over || p.z - lowest(p) > WALL_TOP) {
      p.over = true;
      return;
    }
    const side = Math.sign(hit.d);
    const over = Math.abs(hit.d) - wall;
    p.x -= s.nx * side * over;
    p.y -= s.ny * side * over;
    const vn = p.vx * s.nx + p.vy * s.ny;
    if (vn * side > 0) {
      p.vx -= 1.5 * vn * s.nx;
      p.vy -= 1.5 * vn * s.ny;
      p.wYaw = -p.wYaw * 0.7 + vn * 0.3;
    }
  }
}

function newProp(kind: PropKind, label: string, x: number, y: number, yaw: number, index: number): Prop {
  const size = kind === 'board' ? BOARD : BLOCK;
  const p: Prop = {
    kind, label, homeX: x, homeY: y, homeYaw: yaw, x, y, z: size.hy, vx: 0, vy: 0, vz: 0,
    yaw, pitch: 0, roll: 0, wYaw: 0, wPitch: 0, wRoll: 0, state: 'up', downFor: 0,
    hx: size.hx, hy: size.hy, hz: size.hz, part: 1, piece: false, over: false, index,
  };
  return p;
}

function standUp(p: Prop): void {
  Object.assign(p, { x: p.homeX, y: p.homeY, z: p.hy, vx: 0, vy: 0, vz: 0, yaw: p.homeYaw, pitch: 0, roll: 0, wYaw: 0, wPitch: 0, wRoll: 0, state: 'up', downFor: 0, part: 1, over: false });
}

function nearestFlat(pitch: number): number {
  const q = Math.PI / 2;
  // Odd multiples of 90 degrees: lying on its face or back.
  return (Math.round((pitch - q) / Math.PI) * Math.PI) + q;
}

/**
 * Centre height at which the lowest corner touches the ground. Turned yaw, then pitch about its
 * width, then roll: the world-up parts of its axes are (cos p sin r, cos p cos r, -sin p).
 */
export function lowest(p: Prop): number {
  const cp = Math.cos(p.pitch);
  return p.hx * p.part * Math.abs(cp * Math.sin(p.roll)) + p.hy * Math.abs(cp * Math.cos(p.roll)) + p.hz * Math.abs(Math.sin(p.pitch));
}

export interface BrakeBoard {
  x: number;
  y: number;
  label: string;
  /** Direction of travel there (unit vector). */
  tx: number;
  ty: number;
  /** Track sample beside it. */
  index: number;
}

/** Boards 150, 100 and 50 m before each slow corner that follows a fast stretch, on both sides. */
export function findBrakeBoards(track: Track): BrakeBoard[] {
  const ss = track.samples;
  const n = ss.length;
  const at = (i: number) => ss[((i % n) + n) % n];
  const tight = (i: number) => Math.abs(at(i).curvature) >= 1 / 80;
  const fast = (i: number) => Math.abs(at(i).curvature) < 1 / 150;
  const boards: BrakeBoard[] = [];
  for (let i = 0; i < n; i++) {
    if (!tight(i) || tight(i - 1)) continue;
    // Needs a fast approach (samples are 2 m apart); a long one gets the 150 board too.
    let approach = true;
    for (let j = 8; j <= 30; j++) if (!fast(i - j)) approach = false;
    if (!approach) continue;
    let long = true;
    for (let j = 31; j <= 80; j++) if (!fast(i - j)) long = false;
    for (const dist of long ? [150, 100, 50] : [100, 50]) {
      const k = (((i - dist / 2) % n) + n) % n;
      const s = ss[k];
      for (const side of [1, -1]) {
        if (track.onPitSide(s, side)) continue;
        const wall = side > 0 ? s.wallR : s.wallL;
        // In the run-off, or against the wall where there's little room (street circuits).
        const off = Math.min(s.halfWidth + KERB_WIDTH + 2.5, wall - 0.4);
        if (off < s.halfWidth + 1) continue;
        boards.push({ x: s.x + s.nx * off * side, y: s.y + s.ny * off * side, label: String(dist), tx: s.tx, ty: s.ty, index: k });
      }
    }
  }
  return boards;
}

/**
 * Orange foam blocks at chicanes: a row of three at the first apex of each chicane (left-right or
 * right-left within ~80 m), just past the kerb on the inside where a car cutting it goes, or in the
 * escape road straight on where the inside has no room.
 */
export function findChicaneBlocks(track: Track): { x: number; y: number; yaw: number; index: number }[] {
  const ss = track.samples;
  const n = ss.length;
  const at = (i: number) => ss[((i % n) + n) % n];
  const out: { x: number; y: number; yaw: number; index: number }[] = [];
  let last = -1e9;
  for (let i = 0; i < n && out.length < MAX_CHICANES * 3; i++) {
    const c = at(i).curvature;
    if (Math.abs(c) < CHICANE_CURVE || Math.abs(at(i - 1).curvature) >= CHICANE_CURVE) continue;
    // Peak of this corner, then a corner the other way soon after.
    let peak = i;
    while (Math.abs(at(peak + 1).curvature) > Math.abs(at(peak).curvature) && peak - i < 20) peak++;
    let other = false;
    for (let j = 4; j <= 40; j++) if (at(i + j).curvature * c < 0 && Math.abs(at(i + j).curvature) >= CHICANE_CURVE) other = true;
    if (!other || i - last < 100) continue;
    const s = at(peak);
    // Inside of a right-hander (positive curvature) is the right; where there's no room there,
    // they go in the escape road straight on (Monza), where a car missing the chicane goes.
    const room = (side: number) => (side > 0 ? s.wallR : s.wallL) - s.halfWidth - KERB_WIDTH;
    const inside = c > 0 ? 1 : -1;
    const side = room(inside) >= 3.6 ? inside : room(-inside) >= 7 ? -inside : 0;
    if (side === 0 || track.onPitSide(s, side)) continue;
    const base = s.halfWidth + KERB_WIDTH + (side === inside ? 1.6 : 3);
    last = i;
    for (const along of [-3, 0, 3]) {
      const k = (((peak + Math.round(along / 2)) % n) + n) % n;
      const t: TrackSample = at(k);
      out.push({ x: t.x + t.nx * base * side, y: t.y + t.ny * base * side, yaw: Math.atan2(t.ty, t.tx), index: k });
    }
  }
  return out;
}
