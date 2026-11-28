import { describe, expect, it } from 'vitest';
import { Track } from '../track/track';
import { REAL_TRACK_IDS, TRACKS } from '../tracks';
import { TrackProps, lowest, type Prop } from './trackProps';

const DT = 1 / 60;

/** A car driving straight at a prop from 40 m back. */
function driveInto(props: TrackProps, p: Prop, speed: number, seconds = 4): void {
  const h = p.homeYaw;
  const car = { x: p.homeX - Math.cos(h) * 40, y: p.homeY - Math.sin(h) * 40, heading: h, vx: Math.cos(h) * speed, vy: Math.sin(h) * speed };
  for (let t = 0; t < seconds; t += DT) {
    car.x += car.vx * DT;
    car.y += car.vy * DT;
    props.update([car], DT);
  }
}

describe('foam boards and blocks', () => {
  const track = new Track(TRACKS.silverstone);

  it('every real circuit has brake boards, standing on the ground clear of the track edge', () => {
    for (const id of REAL_TRACK_IDS) {
      const t = new Track(TRACKS[id]);
      const props = new TrackProps(t);
      const boards = props.props.filter((p) => p.kind === 'board');
      expect(boards.length, id).toBeGreaterThan(3);
      for (const b of boards) {
        expect(b.z).toBeCloseTo(lowest(b), 5);
        const hit = t.query(b.x, b.y, b.index)!;
        expect(Math.abs(hit.d), id).toBeGreaterThan(hit.sample.halfWidth);
      }
    }
  });

  it('a car knocks a board flying; it lands flat, and is stood back up once nobody is near', () => {
    const props = new TrackProps(track);
    const p = props.props.find((q) => q.kind === 'board')!;
    driveInto(props, p, 50, 1);
    expect(props.hits).toBe(1);
    expect(['flying', 'down']).toContain(p.state);
    expect(props.crumbs.length).toBeGreaterThan(3);
    // Thrown well clear, ahead of the car.
    for (let t = 0; t < 8; t += DT) props.update([], DT);
    expect(p.state).toBe('down');
    expect(Math.hypot(p.x - p.homeX, p.y - p.homeY)).toBeGreaterThan(5);
    expect(Math.abs(Math.cos(p.pitch) * Math.cos(p.roll))).toBeLessThan(0.05);
    expect(p.z).toBeCloseTo(p.hz, 2);
    // Never through the wall (only over it, flying high).
    const hit = track.query(p.x, p.y, p.index)!;
    if (!p.over) expect(Math.abs(hit.d)).toBeLessThanOrEqual((hit.d >= 0 ? hit.sample.wallR : hit.sample.wallL) + 0.01);
    for (let t = 0; t < 20; t += 0.05) props.update([], 0.05);
    expect(p.state).toBe('up');
    expect(p.x).toBe(p.homeX);
  });

  it('a fast hit snaps a board in two; a reset puts everything back', () => {
    const props = new TrackProps(track);
    const count = props.props.length;
    const p = props.props.find((q) => q.kind === 'board')!;
    driveInto(props, p, 75, 0.7);
    expect(props.props.length).toBe(count + 1);
    expect(p.part).toBe(0.5);
    props.reset();
    expect(props.props.length).toBe(count);
    expect(props.props.every((q) => q.state === 'up' && q.part === 1)).toBe(true);
    expect(props.crumbs).toHaveLength(0);
  });

  it('a car creeping past at walking pace or driving by on the track leaves them standing', () => {
    const props = new TrackProps(track);
    const p = props.props.find((q) => q.kind === 'board')!;
    driveInto(props, p, 1, 1);
    expect(props.hits).toBe(0);
    // Along the racing line beside it.
    const s = track.samples[p.index];
    const car = { x: s.x - s.tx * 30, y: s.y - s.ty * 30, heading: Math.atan2(s.ty, s.tx), vx: s.tx * 80, vy: s.ty * 80 };
    for (let t = 0; t < 1; t += DT) {
      car.x += car.vx * DT;
      car.y += car.vy * DT;
      props.update([car], DT);
    }
    expect(props.hits).toBe(0);
  });

  it('chicanes get foam blocks on the inside', () => {
    const total = REAL_TRACK_IDS.reduce((n, id) => n + new TrackProps(new Track(TRACKS[id])).props.filter((p) => p.kind === 'block').length, 0);
    expect(total).toBeGreaterThan(30);
  });
});
