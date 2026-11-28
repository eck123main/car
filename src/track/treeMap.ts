import type { TrackDef } from './types';

/**
 * Where the real trees are round a circuit, from OpenStreetMap (made by `scripts/osm-trees.ts`,
 * files in `src/tracks/trees/`): a grid of what covers the land (woods by leaf type, scrub,
 * orchards, parks) plus single mapped trees and tree rows. Game coordinates. Loaded on demand,
 * one small file per track, only by the 3D view.
 */
export type Cover = 'none' | 'park' | 'scrub' | 'orchard' | 'mixed' | 'needle' | 'broad';
const CODES: Record<string, Cover> = { '.': 'none', p: 'park', s: 'scrub', o: 'orchard', m: 'mixed', n: 'needle', b: 'broad' };

export interface TreeMapData {
  cell: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
  grid: string;
  trees: number[];
}

export class TreeMap {
  readonly cell: number;
  readonly x0: number;
  readonly y0: number;
  readonly w: number;
  readonly h: number;
  /** Single mapped trees (and tree rows), [x, y] pairs. */
  readonly trees: [number, number][] = [];
  private readonly cover: Cover[];

  constructor(d: TreeMapData) {
    this.cell = d.cell;
    this.x0 = d.x0;
    this.y0 = d.y0;
    this.w = d.w;
    this.h = d.h;
    this.cover = [];
    for (const row of d.grid.split('/')) {
      let n = '';
      for (const ch of row) {
        if (ch >= '0' && ch <= '9') n += ch;
        else {
          const k = n ? parseInt(n, 10) : 1;
          for (let i = 0; i < k; i++) this.cover.push(CODES[ch] ?? 'none');
          n = '';
        }
      }
    }
    for (let i = 0; i + 1 < d.trees.length; i += 2) this.trees.push([d.trees[i], d.trees[i + 1]]);
  }

  /**
   * Whether the map shows anything: with under 1% of the land covered and few single trees, the
   * woods there probably just aren't mapped (Watkins Glen, Magny-Cours), so it's better not used.
   */
  get useful(): boolean {
    const covered = this.cover.filter((c) => c !== 'none').length;
    return covered > this.cover.length * 0.01 || this.trees.length >= 100;
  }

  /** What covers the land at (x, y); outside the map, nothing is known ('none'). */
  at(x: number, y: number): Cover {
    const cx = Math.floor((x - this.x0) / this.cell);
    const cy = Math.floor((y - this.y0) / this.cell);
    if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.h) return 'none';
    return this.cover[cy * this.w + cx] ?? 'none';
  }

  /** Every cell that isn't bare, with its centre. */
  *cells(): Generator<{ x: number; y: number; cover: Cover }> {
    for (let cy = 0; cy < this.h; cy++) {
      for (let cx = 0; cx < this.w; cx++) {
        const cover = this.cover[cy * this.w + cx];
        if (cover && cover !== 'none') yield { x: this.x0 + (cx + 0.5) * this.cell, y: this.y0 + (cy + 0.5) * this.cell, cover };
      }
    }
  }
}

const files = import.meta.glob<TreeMapData>('../tracks/trees/*.json', { import: 'default' });

/** The tree map of a track (by its name, matched to the file of its id), or null if it has none. */
export async function loadTreeMap(name: string, tracks: Record<string, TrackDef>): Promise<TreeMap | null> {
  const id = Object.keys(tracks).find((k) => tracks[k].name === name);
  const load = id ? files[`../tracks/trees/${id}.json`] : undefined;
  if (!load) return null;
  try {
    const map = new TreeMap(await load());
    return map.useful ? map : null;
  } catch {
    return null;
  }
}
