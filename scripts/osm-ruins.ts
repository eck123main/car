/**
 * Old track beside a circuit, from OpenStreetMap (Monza's 1955 banked oval, its "Sopraelevate"):
 * the raceway ways whose name matches, in game coordinates, written into the track file as
 * `scenery.ruins` (each `{ pts: [[x, y], ...], bridge }`, ways joined end to end). Looks only:
 * drawn as banked concrete (`src/render3d/ruins3d.ts`), never physics. Uses the same line-up as
 * scripts/osm-trees.ts (bacinger's GeoJSON centred on its mean, the track's scale).
 *
 *   npx tsx scripts/osm-ruins.ts <f1-circuits.geojson> <track id> <feature id> <name regex>
 *   e.g. ... monza it-1922 "Sopraelevata|anello alta"
 *
 * Map data © OpenStreetMap contributors (ODbL), via the Overpass API.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { TRACKS } from '../src/tracks';

const OVERPASS = [...(process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : []), 'https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

const [file, id, featureId, pattern] = process.argv.slice(2);
const def = TRACKS[id];
if (!file || !def || !featureId || !pattern) throw new Error('Usage: osm-ruins.ts <geojson> <track id> <feature id> <name regex>');
type Feature = { properties: { id: string }; geometry: { coordinates: [number, number][] } };
const f = (JSON.parse(readFileSync(file, 'utf8')) as { features: Feature[] }).features.find((x) => x.properties.id === featureId);
if (!f) throw new Error(`${featureId} not in ${file}`);
const c = f.geometry.coordinates;
const lat0 = c.reduce((s, p) => s + p[1], 0) / c.length;
const lon0 = c.reduce((s, p) => s + p[0], 0) / c.length;
const scale = def.scale ?? 0.5;
const mPerLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
const toGame = (lat: number, lon: number): [number, number] => [+((lon - lon0) * mPerLon * scale).toFixed(1), +(-(lat - lat0) * 110_540 * scale).toFixed(1)];

const r = 2500;
const q = `[out:json][timeout:90];way["highway"="raceway"]["name"~"${pattern}"](around:${r},${lat0},${lon0});out geom tags;`;
type Way = { id: number; tags: Record<string, string>; geometry: { lat: number; lon: number }[] };
let ways: Way[] | null = null;
for (let attempt = 0; attempt < 8 && !ways; attempt++) {
  await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
  const res = await fetch(OVERPASS[attempt % OVERPASS.length], { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'f1-topdown-scenery-script' } }).catch(() => null);
  if (!res?.ok) continue;
  ways = ((await res.json().catch(() => ({ elements: null }))) as { elements: Way[] | null }).elements;
}
if (!ways) throw new Error('Overpass request failed');

// Join ways that meet end to end (same bridge-ness), so banks curve smoothly across them.
type Run = { pts: [number, number][]; bridge: boolean };
let runs: Run[] = ways.filter((w) => w.geometry?.length > 1).map((w) => ({ pts: w.geometry.map((g) => toGame(g.lat, g.lon)), bridge: w.tags.bridge === 'yes' }));
const same = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
let joined = true;
while (joined) {
  joined = false;
  for (let i = 0; i < runs.length && !joined; i++) {
    for (let j = 0; j < runs.length && !joined; j++) {
      if (i === j || runs[i].bridge !== runs[j].bridge) continue;
      const a = runs[i], b = runs[j];
      if (same(a.pts[a.pts.length - 1], b.pts[0])) a.pts.push(...b.pts.slice(1));
      else if (same(a.pts[a.pts.length - 1], b.pts[b.pts.length - 1])) a.pts.push(...b.pts.slice(0, -1).reverse());
      else continue;
      runs = runs.filter((_, k) => k !== j);
      joined = true;
    }
  }
}
console.log(`${id}: ${ways.length} ways -> ${runs.length} runs (${runs.filter((x) => x.bridge).length} bridges), ${runs.reduce((s, x) => s + x.pts.length, 0)} points`);

const path = `src/tracks/${id}.json`;
const src = readFileSync(path, 'utf8');
const start = src.indexOf('"scenery":');
let depth = 0, i = src.indexOf('{', start);
for (; i < src.length; i++) {
  if (src[i] === '{') depth++;
  else if (src[i] === '}' && --depth === 0) break;
}
const scenery = JSON.parse(src.slice(src.indexOf('{', start), i + 1)) as Record<string, unknown>;
scenery.ruins = runs;
writeFileSync(path, src.slice(0, start) + '"scenery": ' + JSON.stringify(scenery) + src.slice(i + 1));
