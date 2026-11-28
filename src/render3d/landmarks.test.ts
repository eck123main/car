import { describe, expect, it } from 'vitest';
import { TRACKS } from '../tracks';
import { Track } from '../track/track';
import { TreeMap } from '../track/treeMap';
import { waterOf } from './landmarks';

describe('circuit landmarks', () => {
  it('every landmark in the track files survived parsing, with lap shares between 0 and 1', () => {
    let count = 0;
    for (const [id, def] of Object.entries(TRACKS)) {
      for (const l of def.scenery?.landmarks ?? []) {
        count++;
        for (const k of ['at', 'from', 'to'] as const) {
          if (l[k] !== undefined) expect(l[k], `${id} ${l.type}.${k}`).toBeGreaterThanOrEqual(0);
          if (l[k] !== undefined) expect(l[k], `${id} ${l.type}.${k}`).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(count).toBeGreaterThan(10);
  });

  it('real lakes from the map sit under the road beside them; tiny ponds are left out', () => {
    const track = new Track(TRACKS.silverstone);
    const s = track.samples[100];
    // A 10 x 10 cell lake 60 m out from the track, and a single-cell pond further on.
    const ox = s.x + s.nx * (s.wallR + 60), oy = s.y + s.ny * (s.wallR + 60);
    const rows: string[] = [];
    for (let r = 0; r < 30; r++) rows.push(r < 10 ? '10w20.' : r === 20 ? '25.w4.' : '30.');
    const map = new TreeMap({ cell: 4, x0: ox, y0: oy, w: 30, h: 30, grid: rows.join('/'), trees: [] });
    const water = waterOf(track, map);
    const level = water.levelAt(ox + 20, oy + 20);
    expect(level).not.toBeNull();
    expect(level!).toBeLessThan(Math.max(...track.samples.map((q) => q.ground)));
    expect(water.levelAt(ox + 25 * 4 + 2, oy + 20 * 4 + 2)).toBeNull();
    expect(water.levelAt(ox + 80, oy + 20)).toBeNull();
    // Margins reach over the shore.
    expect(water.levelAt(ox + 41, oy + 20, 3)).toBe(level);
  });
});
