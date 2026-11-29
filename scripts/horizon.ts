/**
 * The real skyline round each circuit: terrain heights (SRTM 90 m, via the free OpenTopoData API)
 * along 36 bearings out to ~30 km past the track, turned into how high the land rises above the
 * horizon in each direction (the largest elevation angle seen, allowing for the Earth's curve).
 * Written into the track file as `scenery.horizon`: 36 numbers, every 10 degrees clockwise from
 * north, each 1000 x the tangent of that angle (0 = flat or lower land, or sea). The 3D view
 * draws its horizon hills from it (`Scenery3d.addHills`), so Spa sits in the Ardennes, the Red
 * Bull Ring under the Alps, and Miami or Bahrain on flat land. Looks only.
 *
 *   npx tsx scripts/horizon.ts <f1-circuits.geojson> [fitted.geojson ...] [--cache dir] [--dry] [track ids...]
 *
 * Centres: bacinger's features (the mean of their coordinates), else `fit-<id>` features from
 * scripts/fit-osm.ts, else the rough centres below.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Track } from '../src/track/track';
import { TRACKS } from '../src/tracks';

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
};
/** Rough centres [lat, lon] of the circuits traced from OpenStreetMap. */
const ROUGH: Record<string, [number, number]> = {
  'brands-hatch': [51.3569, 0.2631], jerez: [36.7086, -6.0341], zolder: [50.9906, 5.2567], donington: [52.8306, -1.375],
  dijon: [47.3626, 4.899], jarama: [40.6172, -3.5856], anderstorp: [57.264, 13.604], mosport: [44.048, -78.6756],
  aida: [34.915, 134.221], 'bahrain-outer': [26.0325, 50.5106], 'mont-tremblant': [46.188, -74.611], fuji: [35.372, 138.927],
  yeongam: [34.733, 126.417], buddh: [28.349, 77.535], valencia: [39.459, -0.331], adelaide: [-34.9275, 138.617],
  'long-beach': [33.765, -118.189], reims: [49.252, 3.935], detroit: [42.332, -83.042], phoenix: [33.446, -112.07],
};
const BEARINGS = 36;
/** How far past the track's own reach to look (km). */
const DISTANCES = [0.6, 1.2, 2, 3, 4.5, 6.5, 9, 12, 16, 21, 27, 34];
const EARTH = 6_371_000;

const args = process.argv.slice(2);
const ci = args.indexOf('--cache');
const cacheDir = ci >= 0 ? args.splice(ci, 2)[1] : undefined;
const dry = args.includes('--dry');
const geoFiles = args.filter((a) => a.endsWith('.geojson'));
const only = args.filter((a) => !a.endsWith('.geojson') && !a.startsWith('--'));
if (cacheDir && !existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
type Feature = { properties: { id: string; lat0?: number; lon0?: number }; geometry: { coordinates: [number, number][] } };
const features = geoFiles.flatMap((f) => (JSON.parse(readFileSync(f, 'utf8')) as { features: Feature[] }).features);

for (const id of only.length ? only : Object.keys(TRACKS)) {
  const def = TRACKS[id];
  if (!def) continue;
  let centre: [number, number] | null = null;
  const f = features.find((x) => x.properties.id === (FEATURES[id] ?? `fit-${id}`));
  if (f?.properties.lat0 !== undefined) centre = [f.properties.lat0, f.properties.lon0!];
  else if (f) {
    const c = f.geometry.coordinates;
    centre = [c.reduce((s, p) => s + p[1], 0) / c.length, c.reduce((s, p) => s + p[0], 0) / c.length];
  } else if (ROUGH[id]) centre = ROUGH[id];
  if (!centre) {
    console.log(`${id}: no coordinates, skipped`);
    continue;
  }
  const scale = def.scale ?? 0.5;
  const track = new Track({ ...def, scenery: undefined });
  // How far the track reaches from its centre, in real metres.
  let cx = 0, cy = 0;
  for (const s of track.samples) { cx += s.x / track.samples.length; cy += s.y / track.samples.length; }
  const reach = Math.max(...track.samples.map((s) => Math.hypot(s.x - cx, s.y - cy))) / scale;
  const [lat0, lon0] = centre;
  const mPerLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const mPerLat = 110_540;
  const points: [number, number][] = [];
  // The track's own level: the land round its middle.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    points.push([lat0 + (Math.cos(a) * reach * 0.5) / mPerLat, lon0 + (Math.sin(a) * reach * 0.5) / mPerLon]);
  }
  points.push([lat0, lon0]);
  for (let b = 0; b < BEARINGS; b++) {
    const a = (b / BEARINGS) * Math.PI * 2;
    for (const d of DISTANCES) {
      const r = reach + d * 1000;
      points.push([lat0 + (Math.cos(a) * r) / mPerLat, lon0 + (Math.sin(a) * r) / mPerLon]);
    }
  }
  const h = await heights(id, points);
  const level = h.slice(0, 9).sort((p, q) => p - q)[4];
  const horizon: number[] = [];
  for (let b = 0; b < BEARINGS; b++) {
    let best = 0;
    DISTANCES.forEach((d, j) => {
      const r = reach + d * 1000;
      const rise = h[9 + b * DISTANCES.length + j] - level - (r * r) / (2 * EARTH);
      best = Math.max(best, rise / r);
    });
    horizon.push(Math.round(best * 1000));
  }
  console.log(`${id}: level ${Math.round(level)} m, horizon ${horizon.join(' ')}`);
  if (!dry) write(id, horizon);
}

function write(id: string, horizon: number[]): void {
  const file = `src/tracks/${id}.json`;
  const src = readFileSync(file, 'utf8');
  const start = src.indexOf('"scenery":');
  if (start < 0) {
    console.log(`${id}: no scenery block, not written`);
    return;
  }
  let depth = 0, i = src.indexOf('{', start);
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  const scenery = JSON.parse(src.slice(src.indexOf('{', start), i + 1)) as Record<string, unknown>;
  scenery.horizon = horizon;
  writeFileSync(file, src.slice(0, start) + '"scenery": ' + JSON.stringify(scenery) + src.slice(i + 1));
}

/** Heights (m) at [lat, lon] points, 100 per request, at most one request a second. */
async function heights(id: string, points: [number, number][]): Promise<number[]> {
  const cacheFile = cacheDir ? `${cacheDir}/horizon-${id}.json` : null;
  if (cacheFile && existsSync(cacheFile)) {
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8')) as { n: number; heights: number[] };
    if (cached.n === points.length) return cached.heights;
  }
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 100) {
    const batch = points.slice(i, i + 100);
    const url = `https://api.opentopodata.org/v1/srtm90m?locations=${batch.map(([la, lo]) => `${la.toFixed(5)},${lo.toFixed(5)}`).join('|')}`;
    type Answer = { status: string; results?: { elevation: number | null }[] };
    let data = null as Answer | null;
    for (let attempt = 0; attempt < 6 && data?.status !== 'OK'; attempt++) {
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      const res = await fetch(url);
      data = res.ok ? ((await res.json()) as Answer) : null;
    }
    if (data?.status !== 'OK' || !data.results) throw new Error(`${id}: elevation request failed`);
    // No data = sea.
    for (const r of data.results) out.push(r.elevation ?? 0);
  }
  if (cacheFile) writeFileSync(cacheFile, JSON.stringify({ n: points.length, heights: out }));
  return out;
}
