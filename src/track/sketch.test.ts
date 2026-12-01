import { describe, expect, it } from 'vitest';
import { BotDriver, type Difficulty } from '../sim/ai/botDriver';
import { DEFAULT_SETTINGS, Session } from '../sim/session';
import type { PlayerInput } from '../sim/world';
import { CAR_CLASSES } from '../sim/carClass';
import { TimeTrial } from '../sim/timeTrial';
import { SKETCH, bestStart, drawnTrackDef, drsProblem, sketchToCircuit, startAt, type Pt } from './sketch';
import { Track } from './track';

/** A shaky hand going round a polygon (pixels, y down), a point every ~3 px. */
function hand(corners: Pt[], seed = 1): Pt[] {
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
  const out: Pt[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3);
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push([a[0] + (b[0] - a[0]) * t + rnd() * 4, a[1] + (b[1] - a[1]) * t + rnd() * 4]);
    }
  }
  // People stop a little short of where they started.
  return out.slice(0, out.length - 4);
}

const L_SHAPE: Pt[] = [
  [0, 0],
  [600, 0],
  [600, 150],
  [450, 150],
  [450, 300],
  [0, 300],
];
const ZIGZAG: Pt[] = [
  [0, 0],
  [800, 0],
  [800, 300],
  [700, 150],
  [600, 300],
  [500, 150],
  [400, 300],
  [300, 150],
  [200, 300],
  [100, 150],
  [0, 300],
];

function cleanLap(points: Pt[]): number | null {
  const def = drawnTrackDef({ name: 'Test', points: startAt(points, bestStart(points)), hills: 'gentle', setting: 'country', seed: 3 });
  const track = new Track(def);
  const tt = new TimeTrial(track, 'drawn', 'Bot', 'red', 'f1');
  const bot = new BotDriver(track, 'me', 'hard', CAR_CLASSES.f1.params);
  let lap: number | null = null;
  tt.onLap = (l) => (lap = l.time);
  for (let t = 0; t < 240 && lap === null; t += 1 / 120) tt.step(1 / 120, bot.drive(tt.world, { phase: 'practice', raceStart: 0, laps: null, mandatoryStop: false }, 1 / 120));
  return lap;
}

describe('drawing a circuit', () => {
  for (const [name, shape, length] of [
    ['an L shape', L_SHAPE, 2400],
    ['a zigzag', ZIGZAG, 3400],
  ] as const) {
    it(`turns ${name} into a track like the real ones`, () => {
      const r = sketchToCircuit(hand(shape), length);
      expect(r.problems).toEqual([]);
      const points = startAt(r.points, bestStart(r.points));
      const track = new Track(drawnTrackDef({ name, points, hills: 'hilly', setting: 'forest', seed: 1 }));
      expect(Math.abs(track.length - length) / length).toBeLessThan(0.05);
      // No corner tighter than a real hairpin, room for the pit lane, DRS on the straights.
      expect(Math.max(...track.samples.map((s) => Math.abs(s.curvature)))).toBeLessThan(1 / 13);
      expect(track.pit).not.toBeNull();
      expect(track.drsZones.length).toBeGreaterThan(0);
      // Parts of the lap never run onto each other.
      for (const s of track.samples) expect(Math.min(s.maxWallL, s.maxWallR)).toBeGreaterThan(s.halfWidth);
      // Straights come out straight: most of the lap is gentle.
      const straight = track.samples.filter((s) => Math.abs(s.curvature) < 1 / 500).length / track.samples.length;
      expect(straight).toBeGreaterThan(0.3);
      // Hills loop round the lap without a step at the line.
      expect(Math.abs(track.samples[0].z - track.samples[track.samples.length - 1].z)).toBeLessThan(0.3);
    });
  }

  it('a hard bot laps it cleanly (all four wheels never off)', () => {
    const lap = cleanLap(sketchToCircuit(hand(ZIGZAG, 7), 3000).points);
    expect(lap).not.toBeNull();
    expect(lap!).toBeGreaterThan(25);
    expect(lap!).toBeLessThan(80);
  });

  it('bots race a full weekend on it: qualifying, pit stops, everyone finishes', () => {
    const points = sketchToCircuit(hand(L_SHAPE, 5), 2600).points;
    const track = new Track(drawnTrackDef({ name: 'Drawn', points: startAt(points, bestStart(points)), hills: 'hilly', setting: 'country', seed: 2 }));
    const grid: Difficulty[] = ['hard', 'medium', 'easy', 'hard', 'medium', 'easy'];
    const players = grid.map((d, i) => ({ id: `b${i}`, name: `${d} ${i}`, color: 'red' }));
    const session = new Session(track, { ...DEFAULT_SETTINGS, trackId: 'drawn-test', laps: 4, qualifying: true }, players);
    const bots = grid.map((d, i) => new BotDriver(track, `b${i}`, d, CAR_CLASSES.f1.params));
    const dt = 1 / 120;
    for (let t = 0; t < 1200 && session.phase !== 'finished'; t += dt) {
      const ctx = { phase: session.phase, raceStart: session.raceStart, laps: 4, mandatoryStop: true };
      const inputs = new Map<string, PlayerInput>();
      for (const b of bots) inputs.set(b.id, b.drive(session.world, ctx, dt));
      session.step(dt, inputs);
    }
    expect(session.phase).toBe('finished');
    expect(session.standings().filter((s) => s.status === 'dnf')).toHaveLength(0);
    expect(session.world.racers.every((r) => r.pit.stops >= 1)).toBe(true);
  }, 120_000);

  it('a track that crosses itself is refused, and says where', () => {
    const eight: Pt[] = [];
    for (let k = 0; k < 400; k++) {
      const t = (k / 400) * Math.PI * 2;
      eight.push([300 * Math.sin(t), 150 * Math.sin(2 * t)]);
    }
    const r = sketchToCircuit(eight, 2600);
    const cross = r.problems.filter((p) => p.kind === 'cross');
    expect(cross.length).toBeGreaterThan(0);
    expect(Math.hypot(cross[0].x, cross[0].y)).toBeLessThan(150);
  });

  it('a scribble or a line is not a circuit', () => {
    expect(sketchToCircuit([[0, 0], [1, 1]]).problems[0].kind).toBe('short');
    const line: Pt[] = Array.from({ length: 50 }, (_, k) => [k * 10, k % 2]);
    expect(sketchToCircuit(line).problems[0].kind).toBe('short');
  });

  it('the length is kept within the real range', () => {
    expect(sketchToCircuit(hand(L_SHAPE), 99999).length).toBeLessThan(SKETCH.maxLength * 1.03);
    expect(sketchToCircuit(hand(L_SHAPE), 10).length).toBeGreaterThan(SKETCH.minLength * 0.97);
  });

  it('DRS zones must be on straights, of a real length, apart', () => {
    const points = sketchToCircuit(hand(L_SHAPE), 2600).points;
    const track = new Track(drawnTrackDef({ name: 'x', points: startAt(points, bestStart(points)), hills: 'flat', setting: 'country', seed: 0 }));
    const zone = track.drsZones[0];
    expect(drsProblem(track, zone, [])).toBeNull();
    expect(drsProblem(track, { start: zone.start, end: zone.start + 60 }, [])).toMatch(/short/);
    expect(drsProblem(track, zone, [zone])).toMatch(/another/);
    // A stretch through the tightest corner.
    const corner = track.samples.reduce((a, b) => (Math.abs(b.curvature) > Math.abs(a.curvature) ? b : a));
    expect(drsProblem(track, { start: (corner.s - 100 + track.length) % track.length, end: (corner.s + 100) % track.length }, [])).toMatch(/straight/);
  });
});
