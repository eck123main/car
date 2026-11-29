/**
 * Where the real trees are round each circuit, from OpenStreetMap: woods and forests (with their
 * leaf type when mapped), scrub, parks, orchards, tree rows and single mapped trees. Written as a
 * small grid in game coordinates to `src/tracks/trees/<id>.json` (see `src/render3d/treeMap.ts`),
 * which the 3D view plants trees from; tracks without a file get trees by their `flora` only.
 *
 *   npx tsx scripts/osm-trees.ts <f1-circuits.geojson> [more.geojson ...] [--cache dir] [track ids...]
 *
 * The GeoJSON is bacinger/f1-circuits' combined file (the same one `scripts/elevation.ts` uses to
 * line each track up with the real circuit: centred on the mean of its coordinates, scaled).
 * Map data © OpenStreetMap contributors (ODbL), via the Overpass API, one request at a time.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Track } from '../src/track/track';
import { TRACKS } from '../src/tracks';

/** Overpass servers, tried in turn when one fails (the main one is often busy); OVERPASS_URL goes first. */
const OVERPASS = [...(process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : []), 'https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

const FEATURES: Record<string, string> = {
  'albert-park': 'au-1953', bahrain: 'bh-2002', shanghai: 'cn-2004', barcelona: 'es-1991', monaco: 'mc-1929',
  montreal: 'ca-1978', 'paul-ricard': 'fr-1969', 'red-bull-ring': 'at-1969', silverstone: 'gb-1948',
  hockenheim: 'de-1932', hungaroring: 'hu-1986', spa: 'be-1925', monza: 'it-1922', singapore: 'sg-2008',
  sochi: 'ru-2014', suzuka: 'jp-1962', cota: 'us-2012', mexico: 'mx-1962', interlagos: 'br-1940',
  'yas-marina': 'ae-2009', imola: 'it-1953', nurburgring: 'de-1927', portimao: 'pt-2008', mugello: 'it-1914',
  sepang: 'my-1999', istanbul: 'tr-2005', zandvoort: 'nl-1948', 'magny-cours': 'fr-1960', estoril: 'pt-1972',
  jacarepagua: 'br-1977', jeddah: 'sa-2021', miami: 'us-2022', lusail: 'qa-2004', madrid: 'es-2026',
  baku: 'az-2016', 'las-vegas': 'us-2023', indianapolis: 'us-1909', 'buenos-aires': 'ar-1952',
  kyalami: 'za-1961', 'watkins-glen': 'us-1956',
  // Lined up with OpenStreetMap by scripts/fit-osm.ts (their own traces weren't kept).
  ...Object.fromEntries(
    ['brands-hatch', 'jerez', 'zolder', 'donington', 'dijon', 'jarama', 'anderstorp', 'mosport', 'aida', 'bahrain-outer', 'mont-tremblant', 'fuji', 'yeongam', 'buddh', 'valencia', 'adelaide', 'long-beach', 'reims', 'detroit', 'phoenix'].map((id) => [id, `fit-${id}`]),
  ),
};
const SCALES = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
/** Grid cell (game metres) and how far round the track it reaches. */
const CELL = 8;
const MARGIN = 360;
const MAX_TREES = 3000;

const args = process.argv.slice(2);
const ci = args.indexOf('--cache');
const cacheDir = ci >= 0 ? args.splice(ci, 2)[1] : undefined;
const geoFiles = args.filter((a) => a.endsWith('.geojson'));
const only = args.filter((a) => !a.endsWith('.geojson'));
type Feature = { properties: { id: string; lat0?: number; lon0?: number; scale?: number }; geometry: { coordinates: [number, number][] } };
const features = geoFiles.flatMap((f) => (JSON.parse(readFileSync(f, 'utf8')) as { features: Feature[] }).features);
if (cacheDir && !existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
if (!existsSync('src/tracks/trees')) mkdirSync('src/tracks/trees');

type Pt = [number, number];
type El = { type: string; id: number; tags?: Record<string, string>; lat?: number; lon?: number; geometry?: { lat: number; lon: number }[]; members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[] };

for (const id of only.length ? only : Object.keys(FEATURES)) {
  const feature = features.find((f) => f.properties.id === FEATURES[id]);
  if (!feature || !TRACKS[id]) {
    console.log(`${id}: no source coordinates, skipped`);
    continue;
  }
  const track = new Track({ ...TRACKS[id], scenery: undefined });
  const coords = feature.geometry.coordinates;
  // Fitted features say where the game's origin is; bacinger's were centred on their mean.
  const lat0 = feature.properties.lat0 ?? coords.reduce((s, c) => s + c[1], 0) / coords.length;
  const lon0 = feature.properties.lon0 ?? coords.reduce((s, c) => s + c[0], 0) / coords.length;
  const mPerLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const mPerLat = 110_540;
  let best = { scale: 0, fit: Infinity };
  for (const scale of feature.properties.scale ? [feature.properties.scale] : SCALES) {
    const pts = coords.map(([lon, lat]) => [(lon - lon0) * mPerLon * scale, -(lat - lat0) * mPerLat * scale] as Pt);
    let sum = 0;
    for (let i = 0; i < track.samples.length; i += 5) {
      const s = track.samples[i];
      let d = Infinity;
      for (let k = 0; k < pts.length; k++) d = Math.min(d, segDist(s.x, s.y, pts[k], pts[(k + 1) % pts.length]));
      sum += d;
    }
    const fit = sum / Math.ceil(track.samples.length / 5);
    if (fit < best.fit) best = { scale, fit };
  }
  if (best.fit > 10) {
    console.log(`${id}: doesn't line up (${best.fit.toFixed(1)} m), skipped`);
    continue;
  }
  const { scale } = best;
  const toGame = (lat: number, lon: number): Pt => [(lon - lon0) * mPerLon * scale, -(lat - lat0) * mPerLat * scale];

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of track.samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  const x0 = Math.floor((minX - MARGIN) / CELL) * CELL, y0 = Math.floor((minY - MARGIN) / CELL) * CELL;
  const w = Math.ceil((maxX + MARGIN - x0) / CELL), h = Math.ceil((maxY + MARGIN - y0) / CELL);
  const south = lat0 - (y0 + h * CELL) / (mPerLat * scale), north = lat0 - y0 / (mPerLat * scale);
  const west = lon0 + x0 / (mPerLon * scale), east = lon0 + (x0 + w * CELL) / (mPerLon * scale);
  const bbox = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
  const els = [...(await overpass(id, bbox, 'trees')), ...(await overpass(id, bbox, 'water'))];

  // Rasterise: woods beat orchards beat scrub beat parks.
  const grid = new Uint8Array(w * h).fill(0);
  const RANK: Record<string, number> = { '.': 0, p: 1, s: 2, o: 3, m: 4, b: 5, n: 5, w: 9 };
  const CODES = '.psomnbw';
  const trees: Pt[] = [];
  const kindOf = (t: Record<string, string>): string | null => {
    // Lakes, reservoirs, ponds, basins and rivers mapped as areas (not the sea: its coastline is a line).
    if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin') return t.water === 'wastewater' || t.intermittent === 'yes' ? null : 'w';
    if (t.natural === 'wood' || t.landuse === 'forest') return t.leaf_type === 'broadleaved' ? 'b' : t.leaf_type === 'needleleaved' ? 'n' : 'm';
    if (t.landuse === 'orchard') return 'o';
    if (t.natural === 'scrub') return 's';
    if (t.leisure === 'park' || t.leisure === 'garden') return 'p';
    return null;
  };
  let polys = 0;
  for (const el of els) {
    const t = el.tags ?? {};
    if (el.type === 'node' && t.natural === 'tree' && el.lat !== undefined) {
      trees.push(toGame(el.lat, el.lon!));
      continue;
    }
    if (el.type === 'way' && t.natural === 'tree_row' && el.geometry) {
      const pts = el.geometry.map((g) => toGame(g.lat, g.lon));
      for (let k = 0; k + 1 < pts.length; k++) {
        const [a, b] = [pts[k], pts[k + 1]];
        // Trees are full size on a half-size track: one every ~6 game metres.
        const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
        for (let j = 0; j < n; j++) trees.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
      }
      continue;
    }
    const kind = kindOf(t);
    if (!kind) continue;
    let rings: Pt[][] = [];
    if (el.type === 'way' && el.geometry) rings = [el.geometry.map((g) => toGame(g.lat, g.lon))];
    else if (el.type === 'relation' && el.members) rings = joinRings(el.members.filter((m) => m.type === 'way' && m.geometry).map((m) => m.geometry!.map((g) => toGame(g.lat, g.lon))));
    if (!rings.length) continue;
    polys++;
    fill(rings, (cx, cy) => {
      const i = cy * w + cx;
      if (RANK[kind] > RANK[CODES[grid[i]]]) grid[i] = CODES.indexOf(kind);
    });
  }
  function fill(rings: Pt[][], set: (cx: number, cy: number) => void): void {
    let ry0 = Infinity, ry1 = -Infinity;
    for (const r of rings) for (const p of r) { ry0 = Math.min(ry0, p[1]); ry1 = Math.max(ry1, p[1]); }
    const c0 = Math.max(0, Math.floor((ry0 - y0) / CELL)), c1 = Math.min(h - 1, Math.ceil((ry1 - y0) / CELL));
    for (let cy = c0; cy <= c1; cy++) {
      const y = y0 + (cy + 0.5) * CELL;
      const xs: number[] = [];
      for (const r of rings) for (let k = 0; k < r.length; k++) {
        const a = r[k], b = r[(k + 1) % r.length];
        if ((a[1] <= y) !== (b[1] <= y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil((xs[k] - x0) / CELL - 0.5)), b = Math.min(w - 1, Math.floor((xs[k + 1] - x0) / CELL - 0.5));
        for (let cx = a; cx <= b; cx++) set(cx, cy);
      }
    }
  }
  // Run-length rows: "<count><code>" pairs, rows joined by "/".
  const rows: string[] = [];
  for (let cy = 0; cy < h; cy++) {
    let row = '';
    for (let cx = 0; cx < w; ) {
      const v = grid[cy * w + cx];
      let n = 1;
      while (cx + n < w && grid[cy * w + cx + n] === v) n++;
      row += (n > 1 ? n : '') + CODES[v];
      cx += n;
    }
    rows.push(row);
  }
  const inside = trees.filter((p) => p[0] > x0 && p[0] < x0 + w * CELL && p[1] > y0 && p[1] < y0 + h * CELL);
  const kept = inside.length > MAX_TREES ? inside.filter((_, k) => k % Math.ceil(inside.length / MAX_TREES) === 0) : inside;
  const counts: Record<string, number> = {};
  for (const v of grid) counts[CODES[v]] = (counts[CODES[v]] ?? 0) + 1;
  const out = { source: 'OpenStreetMap contributors (ODbL)', cell: CELL, x0, y0, w, h, grid: rows.join('/'), trees: kept.flatMap((p) => [Math.round(p[0]), Math.round(p[1])]) };
  const json = JSON.stringify(out);
  writeFileSync(`src/tracks/trees/${id}.json`, json + '\n');
  const pct = (c: string) => (((counts[c] ?? 0) / (w * h)) * 100).toFixed(0);
  console.log(`${id}: scale ${scale}, ${polys} areas, wood ${pct('b')}/${pct('n')}/${pct('m')}% (broad/needle/mixed), scrub ${pct('s')}%, park ${pct('p')}%, orchard ${pct('o')}%, water ${pct('w')}%, ${kept.length} single trees, ${(json.length / 1024).toFixed(0)} KB`);
}

async function overpass(id: string, bbox: string, what: 'trees' | 'water'): Promise<El[]> {
  const file = cacheDir ? `${cacheDir}/${what}-${id}.json` : null;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as El[];
  const q = what === 'water'
    ? `[out:json][timeout:120];(way["natural"="water"](${bbox});relation["natural"="water"](${bbox});way["waterway"="riverbank"](${bbox});way["landuse"~"^(reservoir|basin)$"](${bbox}););out geom;`
    : `[out:json][timeout:120];(way["natural"~"^(wood|scrub|tree_row)$"](${bbox});relation["natural"~"^(wood|scrub)$"](${bbox});way["landuse"~"^(forest|orchard)$"](${bbox});relation["landuse"~"^(forest|orchard)$"](${bbox});way["leisure"~"^(park|garden)$"](${bbox});relation["leisure"="park"](${bbox});node["natural"="tree"](${bbox}););out geom;`;
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    const res = await fetch(OVERPASS[attempt % OVERPASS.length], { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'f1-topdown-scenery-script' } }).catch(() => null);
    if (!res?.ok) continue;
    const els = ((await res.json().catch(() => ({ elements: null }))) as { elements: El[] | null }).elements;
    if (!els) continue;
    if (file) writeFileSync(file, JSON.stringify(els));
    return els;
  }
  throw new Error(`${id}: Overpass request failed`);
}

/** Member ways of a multipolygon joined end to end into closed rings. */
function joinRings(ways: Pt[][]): Pt[][] {
  const left = ways.map((w) => w.slice());
  const rings: Pt[][] = [];
  const same = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;
  while (left.length) {
    let ring = left.shift()!;
    let grew = true;
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false;
      for (let k = 0; k < left.length; k++) {
        const w = left[k];
        const end = ring[ring.length - 1];
        if (same(w[0], end)) ring = ring.concat(w.slice(1));
        else if (same(w[w.length - 1], end)) ring = ring.concat(w.slice(0, -1).reverse());
        else continue;
        left.splice(k, 1);
        grew = true;
        break;
      }
    }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
}

function segDist(x: number, y: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0;
  return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
}
