import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRACKS } from '../tracks';
import { Track } from './track';
import { TreeMap, loadTreeMap, type TreeMapData } from './treeMap';

const dir = new URL('../tracks/trees/', import.meta.url);

describe('tree maps (real woods from OpenStreetMap)', () => {
  it('decodes the run-length grid', () => {
    const m = new TreeMap({ cell: 10, x0: 0, y0: 0, w: 4, h: 2, grid: '2.b./ps2n', trees: [5, 6] });
    expect(m.at(5, 5)).toBe('none');
    expect(m.at(25, 5)).toBe('broad');
    expect(m.at(5, 15)).toBe('park');
    expect(m.at(35, 15)).toBe('needle');
    expect(m.at(-5, 5)).toBe('none');
    expect(m.trees).toEqual([[5, 6]]);
    expect([...m.cells()].length).toBe(5);
  });

  it('every map belongs to a track, fills its grid and covers the whole track', () => {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const id = file.replace('.json', '');
      expect(TRACKS[id], id).toBeDefined();
      const d = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as TreeMapData;
      const m = new TreeMap(d);
      expect([...m.cells()].length, id).toBeLessThanOrEqual(d.w * d.h);
      const rows = d.grid.split('/');
      expect(rows.length, id).toBe(d.h);
      const track = new Track(TRACKS[id]);
      for (const s of track.samples) {
        expect(s.x > d.x0 && s.x < d.x0 + d.w * d.cell && s.y > d.y0 && s.y < d.y0 + d.h * d.cell, id).toBe(true);
      }
    }
  });

  it("loads a track's map by its name", async () => {
    const m = await loadTreeMap(TRACKS['albert-park'].name, TRACKS);
    expect(m).not.toBeNull();
    expect(m!.trees.length).toBeGreaterThan(500);
    expect(await loadTreeMap('No such track', TRACKS)).toBeNull();
  });
});
