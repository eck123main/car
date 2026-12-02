import { describe, expect, it } from 'vitest';
import { IDLE_INPUT } from '../sim/world';
import { Track } from '../track/track';
import { TRACKS } from '../tracks';
import { PracticeDriver } from './game';
import { BotDriver } from '../sim/ai/botDriver';
import { CAR_CLASSES } from '../sim/carClass';

describe('Practice reset', () => {
  it('waits 5 s, then puts the car back on track', () => {
    const d = new PracticeDriver(new Track(TRACKS.test), 'Me');
    const me = d.world().racer(d.meId)!;
    me.car.impact(30, 2.6, 0);
    expect(me.car.retired).toBe(true);
    d.step(1 / 120, { ...IDLE_INPUT, reset: true });
    expect(d.recoverAt()).not.toBeNull();
    for (let t = 0; t < 4.8; t += 1 / 120) d.step(1 / 120, IDLE_INPUT);
    expect(me.car.retired).toBe(true);
    for (let t = 0; t < 0.4; t += 1 / 120) d.step(1 / 120, IDLE_INPUT);
    expect(me.car.retired).toBe(false);
    expect(d.recoverAt()).toBeNull();
  });
});

describe('Practice ghost', () => {
  it('replays your best lap this session from the second lap on', () => {
    const track = new Track(TRACKS.test);
    const d = new PracticeDriver(track, 'Me');
    const bot = new BotDriver(track, d.meId, 'hard', CAR_CLASSES.f1.params);
    const laps: number[] = [];
    let ghostSeen = 0;
    let closest = Infinity;
    for (let t = 0; t < 200 && laps.length < 3; t += 1 / 120) {
      d.step(1 / 120, bot.drive(d.world(), { phase: 'practice', raceStart: 0, laps: null, mandatoryStop: false }, 1 / 120));
      for (const e of d.takeEvents()) if (e.kind === 'lap') laps.push(e.lap.time);
      const g = d.ghostCars();
      // No ghost until a lap is done; then it drives the same line as the bot, close by.
      if (!laps.length) expect(g).toEqual([]);
      else if (g.length) {
        ghostSeen++;
        const me = d.world().racer(d.meId)!.car;
        closest = Math.min(closest, Math.hypot(g[0].x - me.x, g[0].y - me.y));
        expect(g[0].label).toContain('Best');
      }
    }
    expect(laps.length).toBeGreaterThanOrEqual(2);
    expect(ghostSeen).toBeGreaterThan(100);
    expect(closest).toBeLessThan(5);
    // G hides it.
    const keys = { wasPressed: (code: string) => code === 'KeyG' } as unknown as Parameters<NonNullable<typeof d.handleKeys>>[0];
    d.handleKeys(keys);
    expect(d.ghostCars()).toEqual([]);
  }, 60_000);
});
