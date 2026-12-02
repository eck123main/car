import type { TreeMap } from '../track/treeMap';
import { findBrakeBoards, type BrakeBoard } from './trackProps';
import { KERB_WIDTH, PIT_LANE_INNER, PIT_LANE_WIDTH, PIT_WALL_OFFSET, type Track, type TrackSample } from '../track/track';
import type { ViewBounds } from './camera';
import { Scenery } from './scenery';

/** Kerb band runs from just inside the track edge to KERB_WIDTH outside it. */
const KERB_LINE_WIDTH = KERB_WIDTH + 0.2;
const KERB_CENTRE = KERB_WIDTH / 2 - 0.1;
/** How far inside the wall a wall text's words are painted in the run-off (m), to their middle. */
const PAINT_FROM_WALL = 2.6;

const COLORS = {
  outside: '#1e3a1b',
  grass: '#3b7533',
  gravel: '#c8b37e',
  asphalt: '#46474c',
  pitLane: '#56575d',
  edgeLine: '#e8e8e8',
  kerbRed: '#d22b2b',
  kerbWhite: '#f2f2f2',
  wall: '#c9ced3',
  wallEdge: '#5b6168',
};

type Side = 'R' | 'L';

function edge(s: TrackSample, side: Side, offset: number): [number, number] {
  const sign = side === 'R' ? 1 : -1;
  return [s.x + s.nx * offset * sign, s.y + s.ny * offset * sign];
}

/** Road shading on hills: from these slopes (rise per metre), this dark uphill / light downhill. */
const SLOPE_STEPS = [
  { grade: 0.02, up: 0.06, down: 0.05 },
  { grade: 0.05, up: 0.12, down: 0.09 },
  { grade: 0.09, up: 0.19, down: 0.14 },
];

/** Samples per drawing chunk. Only chunks on screen get drawn. */
const CHUNK = 40;

interface Chunk {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  runoff: Path2D;
  gravel: Path2D;
  asphalt: Path2D;
  edgeLines: Path2D;
  walls: Path2D;
  pitLane: Path2D;
  pitWall: Path2D;
  pitLine: Path2D;
  /** Hills: road shaded darker uphill, lighter downhill, by steepness (SLOPE_STEPS). */
  uphill: Path2D[];
  downhill: Path2D[];
  /** Kerb polylines with their lap distance, so the stripes line up across chunks. */
  kerbs: { path: Path2D; s: number }[];
}

/** A bridge's deck where the track crosses itself (drawn over the road underneath). */
interface Deck {
  /** Road height on it (m): higher decks are drawn over lower ones. */
  z: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  shadow: Path2D;
  parapets: Path2D;
  road: Path2D;
  edgeLines: Path2D;
}

/** Parapets either side of a deck: from the road edge out this far (m). */
const PARAPET = 1.1;

/** Pre-built Path2D shapes for a track, drawn in world metres. */
export { findBrakeBoards, type BrakeBoard };

export class TrackGraphics {
  private readonly chunks: Chunk[] = [];
  private readonly startLine: Path2D[] = [new Path2D(), new Path2D()];
  private readonly brakeBoards: BrakeBoard[];
  private readonly pitLines = new Path2D();
  /** The line between the pit lane's fast lane and its box lane, and the "80" painted on it. */
  private readonly pitDivider = new Path2D();
  private readonly pitLabels: { x: number; y: number; angle: number }[] = [];
  private readonly drsDetect = new Path2D();
  private readonly drsStart = new Path2D();
  private readonly drsLabels: { x: number; y: number; angle: number }[] = [];
  /** Yellow box junctions painted where the track crosses itself at a crossroads. */
  private readonly boxes = new Path2D();
  /** Grandstands, trees and the like around the track (the game only, not the editor). */
  private scenery: Scenery | null;
  /** Words painted in the run-off, from the track's 'wallText' landmarks (the game only). */
  private readonly paintings: { x: number; y: number; angle: number; text: string }[] = [];
  /** Bridges, lowest first. */
  private readonly decks: Deck[];

  /** Redo the scenery's trees from where the real woods are (once the map has loaded). */
  useTreeMap(map: TreeMap): void {
    if (this.scenery) this.scenery = new Scenery(this.track, map);
  }

  constructor(
    readonly track: Track,
    options: { scenery?: boolean } = {},
  ) {
    this.scenery = options.scenery ? new Scenery(track) : null;
    const ss = track.samples;
    const n = ss.length;
    for (const l of options.scenery ? (track.scenery?.landmarks ?? []) : []) {
      if (l.type !== 'wallText') continue;
      const t = ss[Math.floor((l.at ?? 0) * n) % n];
      const off = l.side === 'left' ? -(t.wallL - PAINT_FROM_WALL) : t.wallR - PAINT_FROM_WALL;
      this.paintings.push({ x: t.x + t.nx * off, y: t.y + t.ny * off, angle: Math.atan2(t.ty, t.tx), text: l.text ?? '' });
    }
    for (let i0 = 0; i0 < n; i0 += CHUNK) {
      // One sample of overlap with the next chunk so there are no seams.
      const part: TrackSample[] = [];
      for (let i = i0; i <= Math.min(i0 + CHUNK, n); i++) part.push(ss[i % n]);
      this.chunks.push(buildChunk(part, track.pit?.side ?? 1));
    }

    this.decks = buildDecks(ss);
    for (const c of track.crossroads) {
      const [p0, p1, p2, p3] = track.crossroadsBox(c);
      this.boxes.moveTo(...p0);
      for (const p of [p1, p2, p3, p0, p2]) this.boxes.lineTo(...p);
      this.boxes.moveTo(...p1);
      this.boxes.lineTo(...p3);
    }

    // In the game the boards are drawn live (cars knock them flying: trackProps.ts).
    this.brakeBoards = options.scenery ? [] : findBrakeBoards(track);
    if (track.pit) {
      const side = track.pit.side;
      for (const at of [track.pit.entry, track.pit.exit]) {
        const t = ss[Math.floor(at / 2) % ss.length];
        const a = t.halfWidth * side;
        const b = (t.halfWidth + PIT_LANE_INNER + PIT_LANE_WIDTH) * side;
        this.pitLines.moveTo(t.x + t.nx * a, t.y + t.ny * a);
        this.pitLines.lineTo(t.x + t.nx * b, t.y + t.ny * b);
      }
      const lane = track.pit;
      const along = track.forwardDistance(lane.wallStart, lane.wallEnd);
      const at = (s: number) => ss[Math.floor((((s % track.length) + track.length) % track.length) / 2) % ss.length];
      for (let d = 0; d <= along; d += 2) {
        const t = at(lane.wallStart + d);
        const o = (t.halfWidth + PIT_LANE_INNER + 4) * side;
        if (d === 0) this.pitDivider.moveTo(t.x + t.nx * o, t.y + t.ny * o);
        else this.pitDivider.lineTo(t.x + t.nx * o, t.y + t.ny * o);
      }
      // Speed limit painted in the fast lane at both ends, reading for a driver coming down it.
      for (const s of [lane.wallStart + 6, lane.wallEnd - 14]) {
        const t = at(s);
        const o = (t.halfWidth + PIT_LANE_INNER + 2) * side;
        this.pitLabels.push({ x: t.x + t.nx * o, y: t.y + t.ny * o, angle: Math.atan2(t.ty, t.tx) + Math.PI / 2 });
      }
    }
    for (const zone of track.drsZones) {
      const across = (path: Path2D, at: number) => {
        const t = ss[Math.floor(at / 2) % ss.length];
        path.moveTo(t.x - t.nx * t.halfWidth, t.y - t.ny * t.halfWidth);
        path.lineTo(t.x + t.nx * t.halfWidth, t.y + t.ny * t.halfWidth);
        return t;
      };
      across(this.drsDetect, zone.detect);
      const t = across(this.drsStart, zone.start);
      const lx = t.x + t.tx * 8;
      const ly = t.y + t.ty * 8;
      this.drsLabels.push({ x: lx, y: ly, angle: Math.atan2(t.ty, t.tx) + Math.PI / 2 });
    }

    // Chequered start/finish line across the track at s = 0.
    const s0 = ss[0];
    const squares = 14;
    const size = (s0.halfWidth * 2) / squares;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < squares; col++) {
        const off = -s0.halfWidth + col * size;
        const along = (row - 1) * size;
        const p = (o: number, l: number): [number, number] => [
          s0.x + s0.nx * o + s0.tx * l,
          s0.y + s0.ny * o + s0.ty * l,
        ];
        quad(this.startLine[(row + col) % 2], p(off, along), p(off + size, along), p(off + size, along + size), p(off, along + size));
      }
    }
  }

  /** Draw the track. Pass the visible area to skip everything off screen. */
  draw(ctx: CanvasRenderingContext2D, view?: ViewBounds): void {
    const visible = view
      ? this.chunks.filter((c) => c.maxX >= view.minX && c.minX <= view.maxX && c.maxY >= view.minY && c.minY <= view.maxY)
      : this.chunks;

    this.scenery?.draw(ctx, view);
    // Fills are merged into one path per layer so chunk edges leave no anti-aliasing seams.
    ctx.fillStyle = COLORS.grass;
    ctx.fill(merge(visible, 'runoff'));
    ctx.fillStyle = COLORS.gravel;
    ctx.fill(merge(visible, 'gravel'));
    this.drawPaintings(ctx);
    ctx.fillStyle = COLORS.pitLane;
    ctx.fill(merge(visible, 'pitLane'));
    ctx.lineWidth = 0.25;
    ctx.strokeStyle = '#d8d8d8';
    ctx.setLineDash([3, 3]);
    for (const c of visible) ctx.stroke(c.pitLine);
    ctx.setLineDash([]);
    ctx.lineWidth = 0.4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke(this.pitLines);
    ctx.lineWidth = 0.22;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.stroke(this.pitDivider);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = 'bold 2.6px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const l of this.pitLabels) {
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.angle);
      ctx.fillText('80', 0, 0);
      ctx.restore();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.lineCap = 'butt';
    ctx.lineWidth = KERB_LINE_WIDTH;
    ctx.strokeStyle = COLORS.kerbRed;
    for (const c of visible) for (const k of c.kerbs) ctx.stroke(k.path);
    ctx.setLineDash([2, 2]);
    ctx.strokeStyle = COLORS.kerbWhite;
    for (const c of visible) {
      for (const k of c.kerbs) {
        ctx.lineDashOffset = k.s % 4;
        ctx.stroke(k.path);
      }
    }
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;

    ctx.fillStyle = COLORS.asphalt;
    ctx.fill(merge(visible, 'asphalt'));
    // Hills, so top-down drivers can see the climbs and descents they feel.
    SLOPE_STEPS.forEach((step, k) => {
      ctx.fillStyle = `rgba(0,0,0,${step.up})`;
      for (const c of visible) ctx.fill(c.uphill[k]);
      ctx.fillStyle = `rgba(255,255,255,${step.down})`;
      for (const c of visible) ctx.fill(c.downhill[k]);
    });
    ctx.lineWidth = 0.25;
    ctx.strokeStyle = COLORS.edgeLine;
    for (const c of visible) ctx.stroke(c.edgeLines);

    ctx.lineWidth = 0.4;
    ctx.strokeStyle = '#f2c230';
    ctx.stroke(this.boxes);

    ctx.fillStyle = '#ffffff';
    ctx.fill(this.startLine[0]);
    ctx.fillStyle = '#111111';
    ctx.fill(this.startLine[1]);

    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = COLORS.wallEdge;
    for (const c of visible) ctx.stroke(c.walls);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = COLORS.wall;
    for (const c of visible) ctx.stroke(c.walls);
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = COLORS.wallEdge;
    for (const c of visible) ctx.stroke(c.pitWall);
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = '#e8e8e8';
    for (const c of visible) ctx.stroke(c.pitWall);
    this.drawDecks(ctx, view);

    this.drawBrakeBoards(ctx, view);
    this.drawDrs(ctx);
  }

  /** Heights of the bridge decks, lowest first (cars under one are drawn before it: see drawDecks). */
  get deckLevels(): number[] {
    return this.decks.map((d) => d.z);
  }

  /**
   * Bridges over the road underneath: a shadow, the deck and its parapets. The game draws them
   * again over the cars passing underneath (only decks with z in (above, upTo]).
   */
  drawDecks(ctx: CanvasRenderingContext2D, view?: ViewBounds, above = -Infinity, upTo = Infinity): void {
    for (const d of this.decks) {
      if (d.z <= above || d.z > upTo) continue;
      if (view && (d.maxX < view.minX || d.minX > view.maxX || d.maxY < view.minY || d.minY > view.maxY)) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill(d.shadow);
      ctx.fillStyle = COLORS.wall;
      ctx.fill(d.parapets);
      ctx.lineWidth = 0.3;
      ctx.strokeStyle = COLORS.wallEdge;
      ctx.stroke(d.parapets);
      ctx.fillStyle = COLORS.asphalt;
      ctx.fill(d.road);
      ctx.lineWidth = 0.25;
      ctx.strokeStyle = COLORS.edgeLine;
      ctx.stroke(d.edgeLines);
    }
  }

  private drawDrs(ctx: CanvasRenderingContext2D): void {
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.setLineDash([1, 1]);
    ctx.stroke(this.drsDetect);
    ctx.setLineDash([]);
    ctx.lineWidth = 0.8;
    ctx.stroke(this.drsStart);
    ctx.font = 'bold 3px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const l of this.drsLabels) {
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.angle);
      ctx.fillText('DRS', 0, 0);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';
  }

  private drawPaintings(ctx: CanvasRenderingContext2D): void {
    ctx.font = 'bold 1.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(30,30,45,0.8)';
    for (const p of this.paintings) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';
  }

  private drawBrakeBoards(ctx: CanvasRenderingContext2D, view?: ViewBounds): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 1.6px system-ui, sans-serif';
    for (const b of this.brakeBoards) {
      if (view && (b.x < view.minX - 5 || b.x > view.maxX + 5 || b.y < view.minY - 5 || b.y > view.maxY + 5)) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(b.x - 1.6, b.y - 1.1, 3.2, 2.2);
      ctx.fillStyle = '#111111';
      ctx.fillText(b.label, b.x, b.y + 0.1);
    }
    ctx.textBaseline = 'alphabetic';
  }

  static readonly backgroundColor = COLORS.outside;
}

/** One deck per run of bridge samples (a few samples longer each end, so it covers the join). */
function buildDecks(ss: TrackSample[]): Deck[] {
  const n = ss.length;
  const out: Deck[] = [];
  const start = ss.findIndex((t) => !t.deck);
  if (start < 0) return out;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!ss[i].deck || ss[(i - 1 + n) % n].deck) continue;
    let len = 0;
    while (len < n && ss[(i + len) % n].deck) len++;
    const run: TrackSample[] = [];
    for (let j = -3; j < len + 3; j++) run.push(ss[(((i + j) % n) + n) % n]);
    const shadow = new Path2D();
    const parapets = new Path2D();
    const road = new Path2D();
    const edgeLines = new Path2D();
    const out1 = (t: TrackSample, side: Side) => edge(t, side, t.halfWidth + PARAPET);
    // The shadow falls a little to one side (light from the top left), as far as the deck is high.
    const h = Math.max(...run.map((t) => t.z - t.ground));
    const sx = 0.12 * h;
    const sy = 0.18 * h;
    const shifted = (f: (t: TrackSample) => Pt) => (t: TrackSample): Pt => {
      const [x, y] = f(t);
      return [x + sx, y + sy];
    };
    strip(shadow, run, shifted((t) => out1(t, 'R')), shifted((t) => out1(t, 'L')));
    strip(parapets, run, (t) => out1(t, 'R'), (t) => out1(t, 'L'));
    strip(road, run, (t) => edge(t, 'R', t.halfWidth), (t) => edge(t, 'L', t.halfWidth));
    for (const side of ['R', 'L'] as Side[]) polyline(edgeLines, run, (t) => edge(t, side, t.halfWidth - 0.4));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const t of run) {
      for (const [x, y] of [out1(t, 'R'), out1(t, 'L')]) {
        minX = Math.min(minX, x - 1);
        minY = Math.min(minY, y - 1);
        maxX = Math.max(maxX, x + sx + 1);
        maxY = Math.max(maxY, y + sy + 1);
      }
    }
    out.push({ z: Math.max(...run.map((t) => t.z)), minX, minY, maxX, maxY, shadow, parapets, road, edgeLines });
  }
  return out.sort((a, b) => a.z - b.z);
}

function merge(chunks: Chunk[], layer: 'runoff' | 'gravel' | 'asphalt' | 'pitLane'): Path2D {
  const path = new Path2D();
  for (const c of chunks) path.addPath(c[layer]);
  return path;
}

function buildChunk(part: TrackSample[], pitSide: 1 | -1): Chunk {
  const runoff = new Path2D();
  const gravel = new Path2D();
  const asphalt = new Path2D();
  const edgeLines = new Path2D();
  const walls = new Path2D();
  const pitLane = new Path2D();
  const pitWall = new Path2D();
  const pitLine = new Path2D();
  const pitEdge = (t: TrackSample, off: number): Pt => edge(t, pitSide > 0 ? 'R' : 'L', off);
  for (const run of runs(part, (t) => t.pitWidth > 0)) {
    strip(pitLane, run, (t) => pitEdge(t, t.halfWidth), (t) => pitEdge(t, t.halfWidth + t.pitWidth));
  }
  for (const run of runs(part, (t) => t.pitWall)) {
    polyline(pitWall, run, (t) => pitEdge(t, t.halfWidth + PIT_WALL_OFFSET));
    polyline(pitLine, run, (t) => pitEdge(t, t.halfWidth + PIT_LANE_INNER));
  }
  const kerbs: Chunk['kerbs'] = [];

  strip(runoff, part, (t) => edge(t, 'R', t.wallR), (t) => edge(t, 'L', t.wallL));
  strip(asphalt, part, (t) => edge(t, 'R', t.halfWidth), (t) => edge(t, 'L', t.halfWidth));
  for (const side of ['R', 'L'] as Side[]) {
    const wall = (t: TrackSample) => (side === 'R' ? t.wallR : t.wallL);
    // At a crossroads, lines, kerbs and walls stop short of the other road (clearR / clearL).
    const clear = (t: TrackSample) => (side === 'R' ? t.clearR : t.clearL);
    for (const run of runs(part, (t) => clear(t) >= t.halfWidth - 0.4)) polyline(edgeLines, run, (t) => edge(t, side, t.halfWidth - 0.4));
    for (const run of runs(part, (t) => clear(t) >= wall(t) + 0.7)) polyline(walls, run, (t) => edge(t, side, wall(t)));
    for (const run of runs(part, (t) => (side === 'R' ? t.surfR : t.surfL) === 'gravel')) {
      strip(gravel, run, (t) => edge(t, side, t.halfWidth), (t) => edge(t, side, Math.min(wall(t), clear(t))));
    }
    for (const run of runs(part, (t) => (side === 'R' ? t.kerbR : t.kerbL) && clear(t) >= t.halfWidth + KERB_WIDTH)) {
      const path = new Path2D();
      polyline(path, run, (t) => edge(t, side, t.halfWidth + KERB_CENTRE));
      kerbs.push({ path, s: run[0].s });
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const t of part) {
    for (const [x, y] of [edge(t, 'R', t.wallR + 1), edge(t, 'L', t.wallL + 1)]) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  const uphill = SLOPE_STEPS.map(() => new Path2D());
  const downhill = SLOPE_STEPS.map(() => new Path2D());
  for (let i = 0; i + 1 < part.length; i++) {
    const a = part[i];
    const b = part[i + 1];
    const g = (a.grade + b.grade) / 2;
    let k = -1;
    SLOPE_STEPS.forEach((step, j) => {
      if (Math.abs(g) >= step.grade) k = j;
    });
    if (k < 0) continue;
    quad(g > 0 ? uphill[k] : downhill[k], edge(a, 'L', a.halfWidth), edge(b, 'L', b.halfWidth), edge(b, 'R', b.halfWidth), edge(a, 'R', a.halfWidth));
  }
  return { minX, minY, maxX, maxY, runoff, gravel, asphalt, edgeLines, walls, pitLane, pitWall, pitLine, kerbs, uphill, downhill };
}

type Pt = [number, number];

function polyline(path: Path2D, pts: TrackSample[], f: (t: TrackSample) => Pt): void {
  pts.forEach((t, i) => {
    const [x, y] = f(t);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
}

/** Closed band between two offset curves: forwards along a, back along b. */
function strip(path: Path2D, pts: TrackSample[], a: (t: TrackSample) => Pt, b: (t: TrackSample) => Pt): void {
  polyline(path, pts, a);
  for (let i = pts.length - 1; i >= 0; i--) {
    const [x, y] = b(pts[i]);
    path.lineTo(x, y);
  }
  path.closePath();
}

function quad(path: Path2D, a: [number, number], b: [number, number], c: [number, number], d: [number, number]): void {
  path.moveTo(a[0], a[1]);
  path.lineTo(b[0], b[1]);
  path.lineTo(c[0], c[1]);
  path.lineTo(d[0], d[1]);
  path.closePath();
}

/**
 * Split a list of samples into runs where pred holds. Each run includes the
 * next sample too, so consecutive runs leave no gaps.
 */
function runs(ss: TrackSample[], pred: (s: TrackSample) => boolean): TrackSample[][] {
  const out: TrackSample[][] = [];
  let cur: TrackSample[] | null = null;
  for (let i = 0; i < ss.length; i++) {
    if (pred(ss[i])) {
      (cur ??= []).push(ss[i]);
    } else if (cur) {
      cur.push(ss[i]);
      out.push(cur);
      cur = null;
    }
  }
  if (cur && cur.length > 1) out.push(cur);
  return out;
}
