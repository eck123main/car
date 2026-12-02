import type { Landmark, LandmarkType, RuinRun, SceneryDef, TrackDef } from './types';

type Pt = [number, number];

/** Validate untrusted JSON (a file or localStorage) as a TrackDef. Throws with a readable message. */
export function parseTrackDef(data: unknown): TrackDef {
  if (typeof data !== 'object' || data === null) throw new Error('Track file must be a JSON object');
  const d = data as Record<string, unknown>;
  const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 60) : 'Untitled';
  const width = typeof d.width === 'number' && d.width >= 6 && d.width <= 30 ? d.width : 14;
  if (!Array.isArray(d.points)) throw new Error('Track needs a "points" array');
  const points: Pt[] = [];
  for (const p of d.points) {
    if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      throw new Error('Each point must be [x, y] numbers');
    }
    points.push([p[0], p[1]]);
  }
  if (points.length < 4) throw new Error('Track needs at least 4 points');
  if (points.length > 2000) throw new Error('Track has too many points (max 2000)');
  const def: TrackDef = { name, width, points };
  if (typeof d.scale === 'number' && d.scale >= 0.2 && d.scale <= 1) def.scale = d.scale;
  if (Array.isArray(d.drsZones)) {
    def.drsZones = [];
    for (const z of d.drsZones as Record<string, unknown>[]) {
      const { detect, start, end } = z ?? {};
      if (typeof detect === 'number' && typeof start === 'number' && typeof end === 'number') {
        def.drsZones.push({ detect, start, end });
      }
    }
  }
  if (typeof d.pit === 'object' && d.pit !== null) {
    const side = (d.pit as Record<string, unknown>).side;
    const p = d.pit as Record<string, unknown>;
    if (side === 'left' || side === 'right') {
      def.pit = { side };
      if (typeof p.from === 'number' && typeof p.to === 'number') Object.assign(def.pit, { from: p.from, to: p.to });
    }
  }
  const scenery = parseScenery(d.scenery);
  if (scenery) def.scenery = scenery;
  if (typeof d.elevation === 'object' && d.elevation !== null) {
    const e = d.elevation as Record<string, unknown>;
    if (typeof e.step === 'number' && e.step >= 1 && e.step <= 100 && Array.isArray(e.heights) && e.heights.length >= 4 && e.heights.every((h) => typeof h === 'number' && Number.isFinite(h) && Math.abs(h) < 1000)) {
      def.elevation = { step: e.step, heights: e.heights as number[] };
    }
  }
  if (typeof d.bridges === 'object' && d.bridges !== null) {
    const b = d.bridges as Record<string, unknown>;
    if (typeof b.from === 'number' && Number.isInteger(b.from) && b.from >= 0 && b.from < points.length) def.bridges = { from: b.from, ...(b.reverse === true ? { reverse: true } : {}) };
  }
  if (Array.isArray(d.crossroads)) {
    const list = d.crossroads.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e5));
    if (list.length) def.crossroads = list.slice(0, 20).map(([x, y]) => [x, y]);
  }
  return def;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
const LANDMARKS: LandmarkType[] = ['tunnel', 'water', 'crossover', 'hotel', 'wheel', 'sphere', 'flames', 'sands', 'walls', 'strip', 'stadium', 'sign', 'wallText', 'tower', 'pagoda', 'facades', 'casino', 'rock', 'pool', 'palms', 'village', 'turbines', 'castle', 'arena', 'dome', 'roof'];

/** The 3D look of a track. Anything not understood is left out (it's only scenery). */
function ruinsOf(list: unknown[]): RuinRun[] | undefined {
  const out: RuinRun[] = [];
  for (const r of list) {
    const o = r as { pts?: unknown; bridge?: unknown };
    if (!Array.isArray(o?.pts)) continue;
    const pts = o.pts.filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' && Number.isFinite(p[0] + p[1]));
    if (pts.length >= 2) out.push({ pts, bridge: o.bridge === true });
  }
  return out.length ? out : undefined;
}

function downtownOf(v: unknown): SceneryDef['downtown'] {
  const o = v as Record<string, unknown> | null;
  if (typeof o !== 'object' || o === null) return undefined;
  const [x, y, size] = [o.x, o.y, o.size];
  return typeof x === 'number' && typeof y === 'number' && typeof size === 'number' && Number.isFinite(x + y + size) ? { x, y, size: Math.min(900, Math.max(50, size)), tall: typeof o.tall === 'number' && Number.isFinite(o.tall) ? Math.min(400, Math.max(20, o.tall)) : undefined } : undefined;
}

function parseScenery(data: unknown): SceneryDef | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, options: readonly T[]): T | undefined => (options.includes(v as T) ? (v as T) : undefined);
  const out: SceneryDef = {
    sky: pick(d.sky, ['day', 'dusk', 'night'] as const),
    land: pick(d.land, ['green', 'desert', 'dunes', 'forest'] as const),
    alps: d.alps === true || undefined,
    mountain: pick(d.mountain, COMPASS),
    sea: pick(d.sea, COMPASS),
    city: d.city === true ? true : pick(d.city, COMPASS),
    downtown: downtownOf(d.downtown),
    ruins: Array.isArray(d.ruins) ? ruinsOf(d.ruins) : undefined,
    horizon: Array.isArray(d.horizon) && d.horizon.length >= 4 && d.horizon.every((v) => typeof v === 'number' && Number.isFinite(v)) ? (d.horizon as number[]).map((v) => Math.min(800, Math.max(0, v))) : undefined,
    flora: pick(d.flora, ['temperate', 'alpine', 'boreal', 'pine', 'dunes', 'mediterranean', 'desert', 'semiarid', 'eucalyptus', 'tropical', 'eastasia'] as const),
  };
  if (Array.isArray(d.landmarks)) {
    out.landmarks = [];
    for (const l of d.landmarks as Record<string, unknown>[]) {
      const type = pick(l?.type, LANDMARKS);
      if (!type) continue;
      const lm: Landmark = { type };
      for (const k of ['at', 'from', 'to', 'gap', 'width', 'size'] as const) {
        const v = l[k];
        if (typeof v === 'number' && Number.isFinite(v)) lm[k] = v;
      }
      const side = pick(l.side, ['left', 'right'] as const);
      if (side) lm.side = side;
      if (typeof l.text === 'string') lm.text = l.text.slice(0, 40);
      if (l.boats === true) lm.boats = true;
      const style = pick(l.style, ['riviera', 'downtown'] as const);
      if (style) lm.style = style;
      out.landmarks.push(lm);
    }
  }
  for (const k of Object.keys(out) as (keyof SceneryDef)[]) if (out[k] === undefined) delete out[k];
  return out;
}

export function trackToJson(def: TrackDef): string {
  const rows: string[] = [];
  for (let i = 0; i < def.points.length; i += 6) {
    rows.push('    ' + def.points.slice(i, i + 6).map(([x, y]) => `[${round1(x)}, ${round1(y)}]`).join(', '));
  }
  const pit = def.pit ? `,\n  "pit": ${JSON.stringify(def.pit)}` : '';
  const drs = def.drsZones ? `,\n  "drsZones": ${JSON.stringify(def.drsZones)}` : '';
  const scenery = def.scenery ? `,\n  "scenery": ${JSON.stringify(def.scenery)}` : '';
  const elevation = def.elevation ? `,\n  "elevation": ${JSON.stringify(def.elevation)}` : '';
  return `{\n  "name": ${JSON.stringify(def.name)},\n  "width": ${def.width},${def.scale ? `\n  "scale": ${def.scale},` : ''}\n  "points": [\n${rows.join(',\n')}\n  ]${drs}${pit}${scenery}${elevation}\n}\n`;
}

/**
 * Convert a GeoJSON circuit (LineString of [lon, lat], e.g. from bacinger/f1-circuits)
 * into track points in metres, scaled down by `scale` and cleaned up for editing.
 */
export function trackFromGeoJson(data: unknown, scale: number, fallbackName = 'Imported'): TrackDef {
  const coords = findLineString(data);
  if (!coords || coords.length < 4) throw new Error('No LineString with coordinates found in GeoJSON');
  const lat0 = coords.reduce((s, c) => s + c[1], 0) / coords.length;
  const lon0 = coords.reduce((s, c) => s + c[0], 0) / coords.length;
  const mPerLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const mPerLat = 110_540;
  // North-up: y grows downwards on screen, so flip latitude.
  let pts: Pt[] = coords.map(([lon, lat]) => [(lon - lon0) * mPerLon * scale, -(lat - lat0) * mPerLat * scale]);
  if (dist(pts[0], pts[pts.length - 1]) < 1) pts.pop();

  pts = resampleClosed(pts, 6);
  pts = smoothClosed(pts, 2);
  pts = simplifyClosed(pts, 0.6);
  const props = findProperties(data);
  const name = typeof props?.Name === 'string' ? props.Name : fallbackName;
  return { name, width: 21, scale, points: pts.map(([x, y]) => [round1(x), round1(y)]) };
}

function findLineString(data: unknown): Pt[] | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.type === 'LineString' && Array.isArray(d.coordinates)) {
    return (d.coordinates as unknown[]).filter(
      (c): c is Pt => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]),
    );
  }
  if (d.type === 'Feature') return findLineString(d.geometry);
  if (d.type === 'FeatureCollection' && Array.isArray(d.features)) {
    for (const f of d.features) {
      const line = findLineString(f);
      if (line) return line;
    }
  }
  return null;
}

function findProperties(data: unknown): Record<string, unknown> | null {
  const d = data as { type?: string; properties?: Record<string, unknown>; features?: unknown[] };
  if (d?.type === 'Feature') return d.properties ?? null;
  if (d?.type === 'FeatureCollection' && Array.isArray(d.features)) return findProperties(d.features[0]);
  return null;
}

function resampleClosed(poly: Pt[], spacing: number): Pt[] {
  const n = poly.length;
  let total = 0;
  for (let i = 0; i < n; i++) total += dist(poly[i], poly[(i + 1) % n]);
  const count = Math.max(4, Math.round(total / spacing));
  const step = total / count;
  const out: Pt[] = [];
  let seg = 0;
  let segStart = 0;
  let segLen = dist(poly[0], poly[1]);
  for (let k = 0; k < count; k++) {
    const target = k * step;
    while (segStart + segLen < target && seg < n - 1) {
      segStart += segLen;
      seg++;
      segLen = dist(poly[seg], poly[(seg + 1) % n]);
    }
    const t = segLen > 0 ? (target - segStart) / segLen : 0;
    const a = poly[seg];
    const b = poly[(seg + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

function smoothClosed(pts: Pt[], radius: number): Pt[] {
  const n = pts.length;
  return pts.map((_, i) => {
    let x = 0;
    let y = 0;
    for (let j = -radius; j <= radius; j++) {
      const p = pts[(((i + j) % n) + n) % n];
      x += p[0];
      y += p[1];
    }
    return [x / (2 * radius + 1), y / (2 * radius + 1)];
  });
}

/** Douglas-Peucker on a closed loop. The first point (start line) is always kept. */
function simplifyClosed(pts: Pt[], epsilon: number): Pt[] {
  const loop = [...pts, pts[0]];
  const keep = new Array<boolean>(loop.length).fill(false);
  keep[0] = keep[loop.length - 1] = true;
  // Split at the farthest point so the closed loop doesn't collapse.
  let far = 1;
  for (let i = 1; i < pts.length; i++) if (dist(pts[0], pts[i]) > dist(pts[0], pts[far])) far = i;
  keep[far] = true;
  const stack: [number, number][] = [
    [0, far],
    [far, loop.length - 1],
  ];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment(loop[i], loop[a], loop[b]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx >= 0 && maxD > epsilon) {
      keep[idx] = true;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const len2 = ex * ex + ey * ey;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + ex * t), p[1] - (a[1] + ey * t));
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
