/**
 * Where a real place (latitude, longitude) is beside a track, as a landmark's `at` (share of the
 * lap), `side` and distance past the wall, so landmarks go where they really stand. Uses the same
 * line-up as `scripts/osm-trees.ts` (bacinger's GeoJSON centred on its mean, or a fitted feature).
 *
 *   npx tsx scripts/geo-landmark.ts <geojson> <track id> <lat> <lon>
 */
import { readFileSync } from 'node:fs';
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

const [file, id, latS, lonS] = process.argv.slice(2);
const def = TRACKS[id];
if (!file || !def) throw new Error('Usage: geo-landmark.ts <geojson> <track id> <lat> <lon>');
type Feature = { properties: { id: string; lat0?: number; lon0?: number; scale?: number }; geometry: { coordinates: [number, number][] } };
const features = (JSON.parse(readFileSync(file, 'utf8')) as { features: Feature[] }).features;
const f = features.find((x) => x.properties.id === (FEATURES[id] ?? `fit-${id}`));
if (!f) throw new Error(`${id}: not in ${file}`);
const c = f.geometry.coordinates;
const lat0 = f.properties.lat0 ?? c.reduce((s, p) => s + p[1], 0) / c.length;
const lon0 = f.properties.lon0 ?? c.reduce((s, p) => s + p[0], 0) / c.length;
const scale = f.properties.scale ?? def.scale ?? 0.5;
const mPerLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
const x = (+lonS - lon0) * mPerLon * scale;
const y = -(+latS - lat0) * 110_540 * scale;
const track = new Track({ ...def, scenery: undefined });
let best = track.samples[0], bd = Infinity;
for (const s of track.samples) {
  const d = Math.hypot(s.x - x, s.y - y);
  if (d < bd) { bd = d; best = s; }
}
const side = (x - best.x) * best.nx + (y - best.y) * best.ny >= 0 ? 'right' : 'left';
const wall = side === 'right' ? best.wallR : best.wallL;
console.log(JSON.stringify({ x: +x.toFixed(1), y: +y.toFixed(1), at: +(best.s / track.length).toFixed(3), side, pastWall: Math.round(bd - wall) }));
