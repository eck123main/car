import { parseTrackDef } from '../track/io';
import type { TrackDef } from '../track/types';

/**
 * Circuits players drew ("Draw a track"), kept in this browser. Each has an id starting
 * `drawn-`, used like a built-in track id in the lobby and practice; online the host sends the
 * whole track file at the start, so friends don't need it.
 */
const KEY = 'f1td.drawnTracks';
const MAX = 30;

export interface SavedTrack {
  id: string;
  def: TrackDef;
  /** When it was saved (ms since 1970). */
  made: number;
}

export function isDrawnId(id: string): boolean {
  return id.startsWith('drawn-');
}

export function savedTracks(): SavedTrack[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedTrack[];
    return raw.flatMap((t) => {
      try {
        return typeof t?.id === 'string' && isDrawnId(t.id) ? [{ ...t, def: parseTrackDef(t.def) }] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

function write(list: SavedTrack[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the track lasts this visit only.
  }
}

/** Keep a new circuit (newest first; the oldest go past MAX). */
export function saveTrack(def: TrackDef): SavedTrack {
  const saved = { id: `drawn-${Date.now().toString(36)}`, def, made: Date.now() };
  write([saved, ...savedTracks()].slice(0, MAX));
  return saved;
}

export function deleteSavedTrack(id: string): void {
  write(savedTracks().filter((t) => t.id !== id));
}

export function savedTrackDef(id: string): TrackDef | undefined {
  return savedTracks().find((t) => t.id === id)?.def;
}
