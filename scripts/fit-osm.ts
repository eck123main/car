/**
 * Line a track up with the real circuit on OpenStreetMap when its source trace wasn't kept: start
 * near the circuit (a rough centre below), download the raceways (and, for street circuits, the
 * roads) round it, and search for the shift that puts the track's centreline on them. The track's
 * own `scale` is used (tracks are north-up and never turned). Writes a GeoJSON feature per track
 * (`fit-<id>`, with `lat0`, `lon0`, `scale` in its properties: where the game's (0, 0) is) that
 * `scripts/osm-trees.ts` reads like bacinger's file.
 *
 *   npx tsx scripts/fit-osm.ts <out.geojson> [--cache dir] [--search m] [track ids...]
 *
 * Map data © OpenStreetMap contributors (ODbL), via the Overpass API.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Track } from '../src/track/track';
import { TRACKS } from '../src/tracks';

/** Overpass servers, tried in turn when one fails (the main one is often busy); OVERPASS_URL goes first. */
const OVERPASS = [...(process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : []), 'https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

/** Rough centres [lat, lon]; streets = match the roads too, not just raceways. */
const ROUGH: Record<string, { at: [number, number]; streets?: boolean }> = {
  'brands-hatch': { at: [51.3569, 0.2631] },
  jerez: { at: [36.7086, -6.0341] },
  zolder: { at: [50.9906, 5.2567] },
  donington: { at: [52.8306, -1.375] },
  dijon: { at: [47.3626, 4.899] },
  jarama: { at: [40.6172, -3.5856] },
  anderstorp: { at: [57.264, 13.604] },
  mosport: { at: [44.048, -78.6756] },
  aida: { at: [34.915, 134.221] },
  'bahrain-outer': { at: [26.0325, 50.5106] },
  'mont-tremblant': { at: [46.188, -74.611] },
  fuji: { at: [35.372, 138.927] },
  yeongam: { at: [34.733, 126.417] },
  buddh: { at: [28.349, 77.535] },
  valencia: { at: [39.459, -0.331], streets: true },
  adelaide: { at: [-34.9275, 138.617], streets: true },
  'long-beach': { at: [33.765, -118.189], streets: true },
  reims: { at: [49.252, 3.935], streets: true },
  detroit: { at: [42.332, -83.042], streets: true },
  phoenix: { at: [33.446, -112.07], streets: true },
};
const args = process.argv.slice(2);
const ci = args.indexOf('--cache');
const cacheDir = ci >= 0 ? args.splice(ci, 2)[1] : undefined;
const si = args.indexOf('--search');
/** How far round the rough centre to search (m). */
const SEARCH = si >= 0 ? +args.splice(si, 2)[1] : 700;
const [out, ...only] = args;
if (!out) throw new Error('Usage: fit-osm.ts <out.geojson> [--cache dir] [ids...]');
if (cacheDir && !existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
const features: unknown[] = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as { features: unknown[] }).features : [];

for (const id of only.length ? only : Object.keys(ROUGH)) {
  const def = TRACKS[id];
  const rough = ROUGH[id];
  if (!def || !rough) continue;
  const scale = def.scale ?? 0.5;
  const track = new Track({ ...def, scenery: undefined });
  const [lat0, lon0] = rough.at;
  const mPerLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const mPerLat = 110_540;
  // Track points in real metres from the game origin (east, north).
  const pts = track.samples.filter((_, i) => i % 4 === 0).map((s) => [s.x / scale, -s.y / scale] as [number, number]);
  const reach = Math.max(...pts.map((p) => Math.hypot(p[0], p[1]))) + SEARCH + 200;
  const ways = await overpass(id, lat0, lon0, reach, !!rough.streets);
  // Road points (east, north from the rough centre) in a 10 m hash.
  const hash = new Map<string, [number, number][]>();
  let count = 0;
  for (const w of ways) {
    const g = w.map(([la, lo]) => [(lo - lon0) * mPerLon, (la - lat0) * mPerLat] as [number, number]);
    for (let k = 0; k + 1 < g.length; k++) {
      const n = Math.max(1, Math.ceil(Math.hypot(g[k + 1][0] - g[k][0], g[k + 1][1] - g[k][1]) / 3));
      for (let j = 0; j < n; j++) {
        const p: [number, number] = [g[k][0] + ((g[k + 1][0] - g[k][0]) * j) / n, g[k][1] + ((g[k + 1][1] - g[k][1]) * j) / n];
        const key = `${Math.floor(p[0] / 10)},${Math.floor(p[1] / 10)}`;
        (hash.get(key) ?? hash.set(key, []).get(key)!).push(p);
        count++;
      }
    }
  }
  const CAP = 40;
  const near = (x: number, y: number) => {
    let d = CAP;
    const cx = Math.floor(x / 10), cy = Math.floor(y / 10);
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) for (const p of hash.get(`${cx + i},${cy + j}`) ?? []) d = Math.min(d, Math.hypot(p[0] - x, p[1] - y));
    return d;
  };
  const score = (dx: number, dy: number, every = 1) => {
    let sum = 0, n = 0;
    for (let i = 0; i < pts.length; i += every, n++) sum += near(pts[i][0] + dx, pts[i][1] + dy);
    return sum / n;
  };
  let best = { dx: 0, dy: 0, s: Infinity };
  for (let dx = -SEARCH; dx <= SEARCH; dx += 25) for (let dy = -SEARCH; dy <= SEARCH; dy += 25) {
    const s = score(dx, dy, 6);
    if (s < best.s) best = { dx, dy, s };
  }
  for (const step of [8, 3, 1]) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [ax, ay] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const s = score(best.dx + ax, best.dy + ay, 2);
        if (s < best.s) {
          best = { dx: best.dx + ax, dy: best.dy + ay, s };
          moved = true;
        }
      }
    }
  }
  const fit = score(best.dx, best.dy);
  // Where the game's origin really is.
  const oLat = lat0 + best.dy / mPerLat, oLon = lon0 + best.dx / mPerLon;
  const ok = fit < 12;
  console.log(`${id}: ${count} road points, shift ${best.dx}, ${best.dy} m, mean distance ${fit.toFixed(1)} m${ok ? '' : ' (NOT lined up, left out)'}`);
  if (!ok) continue;
  const coords = track.samples.filter((_, i) => i % 3 === 0).map((s) => [+(oLon + s.x / scale / mPerLon).toFixed(7), +(oLat - s.y / scale / mPerLat).toFixed(7)]);
  const fid = `fit-${id}`;
  const i = features.findIndex((f) => (f as { properties: { id: string } }).properties.id === fid);
  const feature = { type: 'Feature', properties: { id: fid, lat0: oLat, lon0: oLon, scale }, geometry: { type: 'LineString', coordinates: coords } };
  if (i >= 0) features[i] = feature;
  else features.push(feature);
  writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
}

async function overpass(id: string, lat: number, lon: number, r: number, streets: boolean): Promise<[number, number][][]> {
  const file = cacheDir ? `${cacheDir}/fit-${id}.json` : null;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as [number, number][][];
  const roads = streets ? `way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|raceway)$"](around:${Math.round(r)},${lat},${lon});` : '';
  const q = `[out:json][timeout:120];(way["highway"="raceway"](around:${Math.round(r)},${lat},${lon});${roads});out geom;`;
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
    const res = await fetch(OVERPASS[attempt % OVERPASS.length], { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'f1-topdown-scenery-script' } }).catch(() => null);
    if (!res?.ok) continue;
    const els = ((await res.json().catch(() => ({ elements: null }))) as { elements: { geometry?: { lat: number; lon: number }[] }[] | null }).elements;
    if (!els) continue;
    const ways = els.filter((e) => e.geometry).map((e) => e.geometry!.map((g) => [g.lat, g.lon] as [number, number]));
    if (file) writeFileSync(file, JSON.stringify(ways));
    return ways;
  }
  throw new Error(`${id}: Overpass request failed`);
}
