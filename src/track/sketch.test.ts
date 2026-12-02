import { describe, expect, it } from 'vitest';
import { BotDriver, type Difficulty } from '../sim/ai/botDriver';
import { DEFAULT_SETTINGS, Session } from '../sim/session';
import type { PlayerInput } from '../sim/world';
import { CAR_CLASSES } from '../sim/carClass';
import { TimeTrial } from '../sim/timeTrial';
import { onOtherStretches } from '../sim/collisions';
import { SKETCH, bestStart, drawnBridges, drawnTrackDef, drsProblem, fixSketch, randomSketch, sketchToCircuit, startAt, startCandidates, startOnBridge, type FixedSketch, type Pt } from './sketch';
import { BRIDGE_HEIGHT, Track } from './track';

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

const EIGHT: Pt[] = [];
for (let k = 0; k < 400; k++) {
  const t = (k / 400) * Math.PI * 2;
  EIGHT.push([300 * Math.sin(t), 150 * Math.sin(2 * t)]);
}

/** Three straights through one middle point, joined round the outside. */
const STAR: Pt[] = (() => {
  const at = (deg: number): Pt => [400 * Math.cos((deg * Math.PI) / 180), 400 * Math.sin((deg * Math.PI) / 180)];
  const out: Pt[] = [];
  const line = (a: number, b: number) => {
    const [p, q] = [at(a), at(b)];
    for (let k = 0; k < 100; k++) out.push([p[0] + ((q[0] - p[0]) * k) / 100, p[1] + ((q[1] - p[1]) * k) / 100]);
  };
  const arc = (a: number, b: number) => {
    for (let k = 0; k < 40; k++) out.push(at(a + ((b - a) * k) / 40));
  };
  line(180, 0);
  arc(0, 60);
  line(60, 240);
  arc(240, 300);
  line(300, 120);
  arc(120, 180);
  return out;
})();

function cleanLap(points: Pt[]): number | null {
  return cleanLapOn(new Track(drawnTrackDef({ name: 'Test', points: startAt(points, bestStart(points)), hills: 'gentle', setting: 'country', seed: 3 })));
}

function cleanLapOn(track: Track): number | null {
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

  it('bots race a full weekend over and under a bridge: qualifying, pit stops, everyone finishes', () => {
    // An infinity sign: half the field passes under the bridge while the rest go over it.
    const { track } = bridged(EIGHT, 2600);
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

  /** A track from a drawing, started on the first straight with room for the pits off any bridge. */
  function bridged(shape: Pt[], length: number, reverse = false): { track: Track; drawnAt: (i: number) => number } {
    const r = sketchToCircuit(shape, length);
    expect(r.problems).toEqual([]);
    const n = r.points.length;
    const make = (i: number) => new Track(drawnTrackDef({ name: 'x', points: startAt(r.points, i, reverse), bridges: drawnBridges(n, i, reverse), hills: 'gentle', setting: 'country', seed: 4 }));
    const idx = startCandidates(r.points).find((i) => {
      const t = make(i);
      return t.pit && !startOnBridge(t);
    });
    expect(idx).toBeDefined();
    const track = make(idx!);
    // Where along the drawing (0-1) a sample is: its control point, counted from where the pen started.
    const drawnAt = (i: number) => {
      const k = Math.round((track.samples[i].s / track.length) * n);
      return ((((reverse ? idx! - k : idx! + k) % n) + n) % n) / n;
    };
    return { track, drawnAt };
  }

  it('an infinity sign gets a bridge: the part drawn later goes over', () => {
    for (const reverse of [false, true]) {
      const { track, drawnAt } = bridged(EIGHT, 2600, reverse);
      expect(track.bridges).toHaveLength(1);
      const b = track.bridges[0];
      // Wherever the start line went and whichever way it's driven, the later pen stroke is on top.
      expect(drawnAt(b.upper)).toBeGreaterThan(drawnAt(b.lower));
      expect(track.samples[b.upper].z - track.samples[b.lower].z).toBeGreaterThan(BRIDGE_HEIGHT - 0.1);
      expect(track.samples[b.upper].deck).toBe(true);
      expect(track.samples[b.lower].deck).toBe(false);
    }
  });

  it('three roads through one spot stack up: the ground, a bridge, a bridge over both', () => {
    const { track, drawnAt } = bridged(STAR, 3600);
    expect(track.bridges).toHaveLength(3);
    const passes = [...new Set(track.bridges.flatMap((b) => [b.lower, b.upper]))].sort((a, b) => drawnAt(a) - drawnAt(b));
    expect(passes).toHaveLength(3);
    const z = passes.map((i) => track.samples[i].z);
    expect(z[1] - z[0]).toBeGreaterThan(BRIDGE_HEIGHT - 0.1);
    expect(z[2] - z[1]).toBeGreaterThan(BRIDGE_HEIGHT - 0.1);
    // Ramps a car can drive.
    expect(Math.max(...track.samples.map((s) => Math.abs(s.grade)))).toBeLessThan(0.1);
  });

  it('a hard bot laps over and under the bridges cleanly', () => {
    for (const [shape, length] of [[EIGHT, 2600], [STAR, 3600]] as const) {
      expect(cleanLapOn(bridged(shape, length).track)).not.toBeNull();
    }
  });

  it('cars on the bridge and on the road under it never touch', () => {
    const { track } = bridged(EIGHT, 2600);
    const b = track.bridges[0];
    const world = new Session(track, { ...DEFAULT_SETTINGS, trackId: 'drawn-x', laps: 3, qualifying: false }, [{ id: 'a', name: 'a', color: 'red' }, { id: 'b', name: 'b', color: 'blue' }]).world;
    const [a, c] = world.racers.map((r) => r.car);
    for (const [car, i] of [[a, b.lower], [c, b.upper]] as const) {
      const s = track.samples[i];
      Object.assign(car, { x: s.x, y: s.y, heading: Math.atan2(s.ty, s.tx), trackIndex: i });
    }
    expect(onOtherStretches(track, a, c)).toBe(true);
  });

  it('a crossing at a shallow angle is refused, and says where', () => {
    // Two long sides meeting at ~15 degrees: one road would run along the other under the bridge.
    const shallow: Pt[] = [];
    for (let k = 0; k < 400; k++) {
      const t = (k / 400) * Math.PI * 2;
      shallow.push([400 * Math.sin(t), 35 * Math.sin(2 * t)]);
    }
    const r = sketchToCircuit(shallow, 2600);
    const bad = r.problems.filter((p) => p.kind === 'shallow');
    expect(bad.length).toBeGreaterThan(0);
    expect(Math.hypot(bad[0].x, bad[0].y)).toBeLessThan(150);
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

/** A seeded random number source (0-1). */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** The track a fixed drawing makes (as the Draw a track screen saves it). */
function fixedTrack(f: FixedSketch): Track {
  const pts = f.result.points;
  return new Track(drawnTrackDef({ name: 'Fixed', points: startAt(pts, f.startIdx), bridges: drawnBridges(pts.length, f.startIdx, false), pit: f.pit, hills: 'gentle', setting: 'country', seed: 2 }));
}

describe('fixing drawings that do not work as drawn', () => {
  it('a flat crossing is turned into a square one, and drives', () => {
    // Two long sides meeting at ~15 degrees, refused as drawn.
    const shallow: Pt[] = [];
    for (let k = 0; k < 400; k++) {
      const t = (k / 400) * Math.PI * 2;
      shallow.push([400 * Math.sin(t), 35 * Math.sin(2 * t)]);
    }
    expect(sketchToCircuit(shallow, 2600).problems.length).toBeGreaterThan(0);
    const f = fixSketch(shallow, 2600);
    expect(f.ok).toBe(true);
    expect(f.result.problems).toEqual([]);
    expect(f.fixes.length).toBeGreaterThan(0);
    const track = fixedTrack(f);
    expect(track.pit).not.toBeNull();
    expect(startOnBridge(track)).toBe(false);
    expect(cleanLapOn(track)).not.toBeNull();
  });

  it('a drawing that already works is left as it is', () => {
    const f = fixSketch(hand(L_SHAPE), 2400);
    expect(f.ok).toBe(true);
    expect(f.fixes).toEqual([]);
    expect(f.result.points).toEqual(sketchToCircuit(hand(L_SHAPE), 2400).points);
  });

  it('random twisty circuits (Surprise me) nearly all come out drivable', () => {
    let ok = 0;
    for (let seed = 1; seed <= 20; seed++) if (fixSketch(randomSketch(800, 500, seeded(seed)), 2600).ok) ok++;
    expect(ok).toBeGreaterThanOrEqual(19);
  }, 60_000);

  it('fixed circuits, swapped crossings and pit lanes on part of a straight, get a clean hard bot lap', () => {
    // Seed 2: a crossing squared, another swapped into two corners. Seed 3: squared, longer, 3 bridges,
    // the pit lane on the clear part of a straight. Seed 9: longer, pit lane on part of a straight.
    for (const seed of [2, 3, 9]) {
      const f = fixSketch(randomSketch(800, 500, seeded(seed)), 2600);
      expect(f.ok).toBe(true);
      const track = fixedTrack(f);
      expect(track.pit).not.toBeNull();
      // Parts of the lap never run onto each other (bar where they cross on a bridge).
      const n = track.samples.length;
      const atBridge = (i: number) => track.bridges.some((b) => [b.lower, b.upper].some((k) => Math.min(Math.abs(i - k), n - Math.abs(i - k)) < 30));
      track.samples.forEach((q, i) => {
        if (!atBridge(i)) expect(Math.min(q.maxWallL, q.maxWallR)).toBeGreaterThan(q.halfWidth);
      });
      expect(Math.max(...track.samples.map((q) => Math.abs(q.curvature)))).toBeLessThan(1 / 13);
      expect(cleanLapOn(track)).not.toBeNull();
    }
  }, 60_000);

  it('bots race a weekend with stops where the pit lane is only part of a straight', () => {
    const f = fixSketch(randomSketch(800, 500, seeded(9)), 2600);
    expect(f.pit?.from).toBeDefined();
    const track = fixedTrack(f);
    const grid: Difficulty[] = ['hard', 'medium', 'easy', 'hard'];
    const players = grid.map((d, i) => ({ id: `b${i}`, name: `${d} ${i}`, color: 'red' }));
    const session = new Session(track, { ...DEFAULT_SETTINGS, trackId: 'drawn-fixed', laps: 3, qualifying: false }, players);
    const bots = grid.map((d, i) => new BotDriver(track, `b${i}`, d, CAR_CLASSES.f1.params));
    const dt = 1 / 120;
    for (let t = 0; t < 900 && session.phase !== 'finished'; t += dt) {
      const ctx = { phase: session.phase, raceStart: session.raceStart, laps: 3, mandatoryStop: true };
      const inputs = new Map<string, PlayerInput>();
      for (const b of bots) inputs.set(b.id, b.drive(session.world, ctx, dt));
      session.step(dt, inputs);
    }
    expect(session.phase).toBe('finished');
    expect(session.standings().filter((q) => q.status === 'dnf')).toHaveLength(0);
    expect(session.world.racers.every((r) => r.pit.stops >= 1)).toBe(true);
  }, 120_000);
});
