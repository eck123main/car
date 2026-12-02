/** Track file format (JSON). All distances are in metres. */
export interface TrackDef {
  name: string;
  /** Full track width in metres. */
  width: number;
  /**
   * How much the real circuit was scaled down to make this one (0.5 = half size; laps of 30-60 s).
   * Time trial's "Full length" scales it back up (`fullLengthDef`). Missing: drawn at real size.
   */
  scale?: number;
  /** Closed centreline control points [x, y], in driving order. The first point is the start/finish line. */
  points: [number, number][];
  /** Optional DRS zones; found automatically on the longest straights when missing. */
  drsZones?: DrsZone[];
  /** Which side of the start/finish straight the pit lane is on (as at the real circuit). */
  pit?: PitDef;
  /** What makes the circuit recognisable in the 3D view. Looks only: never changes the physics. */
  scenery?: SceneryDef;
  /** Real terrain heights (m) every `step` m of the lap from the start line (scripts/elevation.ts). */
  elevation?: ElevationDef;
  /**
   * The track crosses itself (a drawn track): at each crossing, the stretch drawn later goes over
   * on a bridge. `from` is the control point the pen started at, `reverse` that the lap runs the
   * other way to the drawing. (Suzuka's crossover landmark works the same, from the start line.)
   */
  bridges?: { from: number; reverse?: boolean };
  /**
   * Crossings that are crossroads instead of bridges (drawn tracks): both roads meet at the same
   * height and cars on them can hit each other. Each is the crossing's position (m, like points).
   */
  crossroads?: [number, number][];
}

export interface ElevationDef {
  step: number;
  heights: number[];
}

/** Compass direction (north is up on the map). */
export type Compass = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

/**
 * The look of a circuit in 3D, and its landmarks. Landmarks are placed by share of the lap
 * (0..1 from the start line) and side ('left' / 'right' of the driving direction).
 */
export interface SceneryDef {
  /** Night race (floodlights) or a sunset race. Default: day. */
  sky?: 'day' | 'dusk' | 'night';
  /** Desert (sand, few trees), dunes (sandy grass) or forest (more trees). Default: green. */
  land?: 'green' | 'desert' | 'dunes' | 'forest';
  /** Taller mountains round the horizon (e.g. the Alps). */
  alps?: boolean;
  /** A big mountain on the horizon in this direction (Mount Fuji). */
  mountain?: Compass;
  /** Sea beyond the circuit in this direction. */
  sea?: Compass;
  /** Tall city buildings: all round the circuit (true), or downtown in that direction. */
  city?: boolean | Compass;
  /**
   * A real downtown's skyline where it really stands: game x, y from its latitude and longitude
   * (scripts/geo-landmark.ts), its radius, and its tallest towers (m). Drawn through the haze.
   */
  downtown?: { x: number; y: number; size: number; tall?: number };
  /**
   * The real skyline (scripts/horizon.ts): how high the land rises over the horizon every 10
   * degrees clockwise from north, as 1000 x the tangent of the angle. Without it, made-up hills.
   */
  horizon?: number[];
  /** Old track beside the circuit, from OpenStreetMap (Monza's banked oval, scripts/osm-ruins.ts). */
  ruins?: RuinRun[];
  /** What trees grow there (the region's mix); default from `land`. */
  flora?: Flora;
  landmarks?: Landmark[];
}

/** A stretch of old track in game coordinates; `bridge` where it crosses over the circuit. */
export interface RuinRun {
  pts: [number, number][];
  bridge: boolean;
}

export type Flora = 'temperate' | 'alpine' | 'boreal' | 'pine' | 'dunes' | 'mediterranean' | 'desert' | 'semiarid' | 'eucalyptus' | 'tropical' | 'eastasia';

export type LandmarkType =
  /** Roof over the track from `from` to `to` (Monaco). */
  | 'tunnel'
  /** Water beside the track from `from` to `to`, `gap` m past the wall, `width` m wide; `boats`. */
  | 'water'
  /** Where the track crosses itself, the later stretch goes over a bridge (Suzuka). */
  | 'crossover'
  /** A building spanning the track at `at` (Yas Marina hotel). */
  | 'hotel'
  /** Big wheel at `at`, `gap` m past the wall, `size` = radius. */
  | 'wheel'
  /** A huge glowing sphere (Las Vegas), `size` = radius. */
  | 'sphere'
  /** Three flame-shaped towers (Baku). */
  | 'flames'
  /** Three towers with a ship-like park on top (Marina Bay Sands). */
  | 'sands'
  /** Old stone city walls with towers along the track from `from` to `to` (Baku). */
  | 'walls'
  /** Tall buildings along the track from `from` to `to` (the Las Vegas Strip). */
  | 'strip'
  /** Stadium stands on both sides from `from` to `to` (Mexico's Foro Sol). */
  | 'stadium'
  /** Words painted on the wall at `at` (the Wall of Champions). */
  | 'sign'
  /** Small words painted straight on the wall at `at`, following its curve (in 2D, in the run-off beside it). */
  | 'wallText'
  /** Observation tower with red streamers fanning down to the ground (COTA), `size` = height. */
  | 'tower'
  /** Stacked glass floors under wide roofs (the Indianapolis Pagoda), `size` = height. */
  | 'pagoda'
  /** Blocks right behind the barriers from `from` to `to`, `gap` m past the wall, up to `size` m tall, `style` riviera (Monaco) or downtown. */
  | 'facades'
  /** The Monte Carlo Casino with its gardens and fountain at `at`. */
  | 'casino'
  /** A rock with an old town and a palace on top (Monaco-Ville), `size` = half its length. */
  | 'rock'
  /** A swimming pool on a deck over the water at `at`, `gap` m past the wall. */
  | 'pool'
  /** Palm trees in a row from `from` to `to`, `gap` m past the wall. */
  | 'palms'
  /** Houses with pitched roofs round a church at `at`, `gap` m out, `size` = radius. */
  | 'village'
  /** Wind turbines from `from` to `to`, `gap` m out, `size` = hub height. */
  | 'turbines'
  /** A castle on a hill at `at` (the Nürburg), `size` = across. */
  | 'castle'
  /** An open football stadium with a canopy (Miami), `size` = half its length. */
  | 'arena'
  /** A geodesic steel-lattice dome (Montreal's Biosphère), `size` = radius. */
  | 'dome'
  /** A huge low red roof with a glass funnel (Yas Island's theme park), `size` = radius. */
  | 'roof';

export interface Landmark {
  type: LandmarkType;
  at?: number;
  from?: number;
  to?: number;
  side?: 'left' | 'right';
  /** Distance past the wall (m). */
  gap?: number;
  width?: number;
  size?: number;
  text?: string;
  boats?: boolean;
  /** Facades: `riviera` (default) or `downtown`. */
  style?: 'riviera' | 'downtown';
}

export interface PitDef {
  side: 'left' | 'right';
  /**
   * Optional lap distances (m, negative = before the start line) where the lane starts and
   * ends. Without them the lane follows the start/finish straight. Needed for circuits like
   * Monaco whose pit lane runs round corners.
   */
  from?: number;
  to?: number;
}

/** Distances along the lap (m) from the start line. */
export interface DrsZone {
  /** Gap to the car ahead is measured here. */
  detect: number;
  /** DRS can be opened between start and end. */
  start: number;
  end: number;
}

export type SurfaceType = 'asphalt' | 'kerb' | 'grass' | 'gravel' | 'wall' | 'pit';

export interface Surface {
  type: SurfaceType;
  /** Grip multiplier relative to dry asphalt. */
  grip: number;
  /** Extra rolling drag as a deceleration in m/s^2. */
  drag: number;
  /** Extra drag that grows with speed (deceleration per m/s), so going off is never faster. */
  dragPerSpeed: number;
}

export const SURFACES: Record<SurfaceType, Surface> = {
  asphalt: { type: 'asphalt', grip: 1, drag: 0, dragPerSpeed: 0 },
  kerb: { type: 'kerb', grip: 0.95, drag: 0.2, dragPerSpeed: 0 },
  grass: { type: 'grass', grip: 0.7, drag: 1.5, dragPerSpeed: 0.33 },
  gravel: { type: 'gravel', grip: 0.6, drag: 3.5, dragPerSpeed: 0.6 },
  wall: { type: 'wall', grip: 0.4, drag: 4, dragPerSpeed: 0.4 },
  pit: { type: 'pit', grip: 1, drag: 0, dragPerSpeed: 0 },
};
