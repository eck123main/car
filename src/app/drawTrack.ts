import { Track, type TrackSample } from '../track/track';
import { SETTINGS, SKETCH, drawnBridges, drawnTrackDef, drsProblem, drsZone, nearestPoint, sketchToCircuit, startAt, startCandidates, startOnBridge, type Hills, type Pt, type SketchResult } from '../track/sketch';
import type { DrsZone, TrackDef } from '../track/types';
import { deleteSavedTrack, saveTrack, savedTracks } from '../tracks/drawn';
import { circuitSvg } from './home';
import { el, show } from './ui';

/**
 * "Draw a track": outline a circuit freehand in a box, then place the start line, the pit
 * lane's side and the DRS zones, name it and drive it (practice, bots, party, or a lobby with
 * friends). The geometry (making the outline drive like a real circuit) is in track/sketch.ts.
 */

export type DriveHow = 'practice' | 'bots' | 'party' | 'lobby';

export interface DesignerActions {
  onDrive: (id: string, how: DriveHow) => void;
  onBack: () => void;
}

const DRIVE_LABELS: [DriveHow, string][] = [
  ['practice', 'Practice'],
  ['bots', 'Race bots'],
  ['party', 'Party race'],
  ['lobby', 'Race friends'],
];

/** Your drawn circuits, and a button to draw a new one. */
export function showTrackDesigner(a: DesignerActions): void {
  const list = savedTracks();
  const rows = list.map((t) => {
    const km = (new Track(t.def).length / 1000).toFixed(2);
    return el(
      'div',
      { class: 'drawn-row' },
      el('div', { class: 'drawn-art' }, circuitSvg(t.id, t.def)),
      el(
        'div',
        { class: 'drawn-info' },
        el('b', {}, t.def.name),
        el('span', { class: 'muted' }, `${km} km · ${t.def.drsZones?.length ?? 0} DRS zone${t.def.drsZones?.length === 1 ? '' : 's'}`),
        el('div', { class: 'drawn-buttons' }, ...DRIVE_LABELS.map(([how, label]) => el('button', { class: 'chip', onclick: () => a.onDrive(t.id, how) }, label))),
      ),
      el(
        'button',
        {
          class: 'small',
          title: 'Delete',
          onclick: () => {
            if (!confirmDelete(t.def.name)) return;
            deleteSavedTrack(t.id);
            showTrackDesigner(a);
          },
        },
        '✕',
      ),
    );
  });
  show(
    el(
      'div',
      { class: 'screen' },
      el(
        'div',
        { class: 'card wide' },
        el('h1', {}, 'Draw a ', el('span', {}, 'track')),
        el('p', { class: 'sub' }, 'Outline any circuit you like; it is made into a real one: proper straights, corners no tighter than a real hairpin, a pit lane and DRS zones.'),
        rows.length ? el('div', { class: 'drawn-list' }, ...rows) : el('p', { class: 'muted' }, 'No circuits yet: draw your first one.'),
        el('div', { class: 'buttons sticky' }, el('button', { class: 'primary', onclick: () => showDrawer(a) }, 'Draw a new track'), el('button', { onclick: a.onBack }, 'Back')),
      ),
    ),
  );
}

function confirmDelete(name: string): boolean {
  // A plain confirm: deleting can't be undone.
  return typeof window.confirm !== 'function' || window.confirm(`Delete "${name}"? This can't be undone.`);
}

type Step = 1 | 2 | 3 | 4;

interface DrawState {
  step: Step;
  /** The pen's path, in canvas CSS pixels. */
  stroke: Pt[];
  length: number;
  result: SketchResult | null;
  startIdx: number;
  reverse: boolean;
  pitSide: 'auto' | 'left' | 'right';
  zones: { start: number; end: number }[];
  /** Zones were set by the player (else the automatic ones are offered). */
  zonesSet: boolean;
  name: string;
  setting: string;
  hills: Hills;
  seed: number;
}

const STEP_TITLES: Record<Step, string> = {
  1: 'Draw the circuit',
  2: 'Start line and pits',
  3: 'DRS zones',
  4: 'Name it',
};

const STEP_HELP: Record<Step, string> = {
  1: 'Draw it in one go: put the pen down anywhere, go round, and finish where you started. Draw the direction you want to race. Straights, hairpins, chicanes, zigzags. Crossing over is fine: the part you draw later goes over on a bridge (cross the same spot again and it goes over both).',
  2: 'Click the track where the start/finish line goes: a long straight, with room for the grid behind it and the pit lane beside it.',
  3: `Drag along a straight to make a DRS zone (${SKETCH.minDrsLength}-${SKETCH.maxDrsLength} m, up to ${SKETCH.maxDrsZones}). Detection is ${SKETCH.drsDetect} m before each one.`,
  4: 'Give it a name and a setting, then save it and drive.',
};

function showDrawer(a: DesignerActions): void {
  const st: DrawState = {
    step: 1,
    stroke: [],
    length: SKETCH.defaultLength,
    result: null,
    startIdx: 0,
    reverse: false,
    pitSide: 'auto',
    zones: [],
    zonesSet: false,
    name: `My circuit ${savedTracks().length + 1}`,
    setting: 'country',
    hills: 'gentle',
    seed: Math.floor(Math.random() * 1000),
  };

  const canvas = el('canvas', { class: 'draw-canvas' });
  const title = el('h1', {});
  const help = el('p', { class: 'sub', style: 'margin-bottom:10px' });
  const note = el('p', { class: 'muted draw-note' });
  const controls = el('div', { class: 'settings', style: 'margin-top:12px' });
  const back = el('button', {});
  const next = el('button', { class: 'primary' });
  const dots = el('div', { class: 'draw-steps' });

  // ---------- The circuit as it stands (cached: building a Track takes a few ms).
  let cache: { key: string; track: Track } | null = null;
  const points = (): Pt[] => (st.result ? startAt(st.result.points, st.startIdx, st.reverse) : []);
  const zonesFor = (track: Track): DrsZone[] => st.zones.map((z) => drsZone(track, z.start, z.end));
  const bridges = () => drawnBridges(st.result?.points.length ?? 1, st.startIdx, st.reverse);
  const def = (withZones: boolean): TrackDef => {
    const base: TrackDef = { name: st.name, width: SKETCH.width, points: points(), pit: st.pitSide === 'auto' ? undefined : { side: st.pitSide }, bridges: bridges() };
    const L = st.result?.length ?? 1;
    if (withZones) base.drsZones = st.zones.map((z) => ({ detect: (z.start - SKETCH.drsDetect + L) % L, start: z.start, end: z.end }));
    return base;
  };
  const track = (): Track | null => {
    if (!st.result || st.result.problems.length) return null;
    const key = `${st.result.length}|${st.startIdx}|${st.reverse}|${st.pitSide}|${st.step >= 3 ? JSON.stringify(st.zones) : 'auto'}`;
    if (cache?.key !== key) cache = { key, track: new Track(def(st.step >= 3)) };
    return cache.track;
  };

  // ---------- Drawing on the canvas.
  const ctx = canvas.getContext('2d')!;
  let cssW = 0;
  let cssH = 0;
  const fit = (): void => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = rect.width;
    cssH = rect.height;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  /** Metres to canvas pixels for the current circuit (fitted with a margin). */
  let view = { s: 1, ox: 0, oy: 0 };
  const fitView = (pts: Pt[]): void => {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pad = 34;
    const s = Math.min((cssW - 2 * pad) / Math.max(1, x1 - x0), (cssH - 2 * pad) / Math.max(1, y1 - y0));
    view = { s, ox: cssW / 2 - ((x0 + x1) / 2) * s, oy: cssH / 2 - ((y0 + y1) / 2) * s };
  };
  const px = (x: number, y: number): Pt => [x * view.s + view.ox, y * view.s + view.oy];
  const toWorld = (cx: number, cy: number): Pt => [(cx - view.ox) / view.s, (cy - view.oy) / view.s];

  const paper = (): void => {
    ctx.fillStyle = '#10151a';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.strokeStyle = 'rgba(120, 160, 200, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0.5; x < cssW; x += 20) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
    }
    for (let y = 0.5; y < cssH; y += 20) {
      ctx.moveTo(0, y);
      ctx.lineTo(cssW, y);
    }
    ctx.stroke();
  };

  const strokePath = (pts: Pt[], close: boolean): void => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    if (close) ctx.closePath();
  };

  /** The circuit from its track samples: grass edge, road, pit lane, start line, DRS. */
  const drawTrack = (t: Track): void => {
    const roadW = Math.max(3, SKETCH.width * view.s);
    const centre = t.samples.map((s) => px(s.x, s.y));
    ctx.lineJoin = ctx.lineCap = 'round';
    // Run-off and the road.
    ctx.strokeStyle = '#2b5a32';
    ctx.lineWidth = roadW * 2.2;
    strokePath(centre, true);
    ctx.stroke();
    ctx.strokeStyle = '#4a4d55';
    ctx.lineWidth = roadW;
    strokePath(centre, true);
    ctx.stroke();
    // Pit lane beside the start straight.
    if (t.pit) {
      const side = t.pit.side;
      const lane: Pt[][] = [];
      let run: Pt[] = [];
      for (const s of t.samples) {
        if (s.pit) {
          const off = s.halfWidth + 6;
          run.push(px(s.x + s.nx * off * side, s.y + s.ny * off * side));
        } else if (run.length) {
          lane.push(run);
          run = [];
        }
      }
      if (run.length) lane.push(run);
      for (const [color, w] of [['#1d1f24', 10], ['#8b909a', 7]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, w * view.s);
        for (const r of lane) {
          strokePath(r, false);
          ctx.stroke();
        }
      }
    }
    // DRS zones, green, with a white tick at detection.
    const n = t.samples.length;
    const step = t.length / n;
    const along = (from: number, len: number): Pt[] => {
      const out: Pt[] = [];
      for (let d = 0; d <= len; d += step) {
        const s = t.samples[Math.floor(((from + d) % t.length) / step) % n];
        out.push(px(s.x, s.y));
      }
      return out;
    };
    for (const z of t.drsZones) {
      ctx.strokeStyle = '#2ecc40';
      ctx.lineWidth = Math.max(2, roadW * 0.45);
      strokePath(along(z.start, t.forwardDistance(z.start, z.end)), false);
      ctx.stroke();
      const d = t.samples[Math.floor(z.detect / step) % n];
      tick(d.x, d.y, d.nx, d.ny, roadW * 0.75, '#ffffff', 2);
    }
    // Bridges over the road underneath: the deck and its parapets, lowest first, with a shadow.
    const n0 = t.samples.length;
    const decks: TrackSample[][] = [];
    let run: TrackSample[] = [];
    for (let k = 0; k <= n0; k++) {
      const s = t.samples[k % n0];
      if (s.deck && k < n0) run.push(s);
      else if (run.length) {
        decks.push(run);
        run = [];
      }
    }
    if (decks.length > 1 && t.samples[0].deck && t.samples[n0 - 1].deck) decks[0] = [...decks.pop()!, ...decks[0]];
    decks.sort((p, q) => p[0].z - q[0].z);
    for (const deck of decks) {
      const line = deck.map((s) => px(s.x, s.y));
      ctx.lineCap = 'butt';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = roadW * 1.5;
      ctx.save();
      ctx.translate(3, 4);
      strokePath(line, false);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#d9dde3';
      ctx.lineWidth = roadW * 1.35;
      strokePath(line, false);
      ctx.stroke();
      ctx.strokeStyle = '#4a4d55';
      ctx.lineWidth = roadW;
      strokePath(line, false);
      ctx.stroke();
      // Its own DRS stripe, back on top.
      ctx.strokeStyle = '#2ecc40';
      ctx.lineWidth = Math.max(2, roadW * 0.45);
      for (const z of t.drsZones) {
        const inZone = deck.filter((s) => t.inRange(s.s, z.start, z.end));
        if (inZone.length > 1) {
          strokePath(inZone.map((s) => px(s.x, s.y)), false);
          ctx.stroke();
        }
      }
      ctx.lineCap = 'round';
    }
    // Start/finish: a chequered bar, an arrow for the direction.
    const s0 = t.samples[0];
    tick(s0.x, s0.y, s0.nx, s0.ny, roadW * 0.85, '#ffffff', 4);
    const a = px(s0.x, s0.y);
    const ahead = t.samples[Math.min(n - 1, Math.round(40 / step))];
    const b = px(ahead.x, ahead.y);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    ctx.save();
    ctx.translate(b[0], b[1]);
    ctx.rotate(ang);
    ctx.fillStyle = '#ffd400';
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-5, -6);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const tick = (x: number, y: number, nx: number, ny: number, half: number, color: string, width: number): void => {
    const c = px(x, y);
    const h = half / 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(c[0] - nx * h, c[1] - ny * h);
    ctx.lineTo(c[0] + nx * h, c[1] + ny * h);
    ctx.stroke();
  };

  /** A 100 m bar, bottom left, for scale. */
  const scaleBar = (): void => {
    const len = 100 * view.s;
    ctx.strokeStyle = '#c9ccd3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, cssH - 14);
    ctx.lineTo(14 + len, cssH - 14);
    ctx.stroke();
    ctx.fillStyle = '#c9ccd3';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('100 m', 14, cssH - 20);
  };

  let drag: { from: number; to: number } | null = null;

  const render = (): void => {
    if (!cssW) fit();
    paper();
    const r = st.result;
    if (st.step === 1 && (drawing || !r)) {
      // The pen line as drawn, with a dot where it started.
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 3;
      ctx.lineJoin = ctx.lineCap = 'round';
      strokePath(st.stroke, false);
      ctx.stroke();
      if (st.stroke.length) {
        ctx.fillStyle = '#ffd400';
        ctx.beginPath();
        ctx.arc(st.stroke[0][0], st.stroke[0][1], 6, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!st.stroke.length) {
        ctx.fillStyle = 'rgba(200, 210, 230, 0.35)';
        ctx.font = '600 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Draw your circuit here', cssW / 2, cssH / 2);
        ctx.textAlign = 'left';
      }
      return;
    }
    if (!r || !r.points.length) return;
    const t = track();
    fitView(points());
    if (t) drawTrack(t);
    else {
      // Problems: the line in grey, red rings where it goes wrong.
      ctx.strokeStyle = '#6a6d75';
      ctx.lineWidth = Math.max(3, SKETCH.width * view.s);
      ctx.lineJoin = ctx.lineCap = 'round';
      strokePath(points().map((p) => px(p[0], p[1])), true);
      ctx.stroke();
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 3;
      for (const p of r.problems) {
        const c = px(p.x, p.y);
        ctx.beginPath();
        ctx.arc(c[0], c[1], 16, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (drag && t) {
      const n = t.samples.length;
      const step = t.length / n;
      ctx.strokeStyle = 'rgba(46, 204, 64, 0.6)';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = Math.max(3, SKETCH.width * view.s * 0.6);
      ctx.beginPath();
      const len = t.forwardDistance(drag.from, drag.to);
      for (let d = 0; d <= len; d += step) {
        const s = t.samples[Math.floor(((drag.from + d) % t.length) / step) % n];
        const c = px(s.x, s.y);
        if (d === 0) ctx.moveTo(c[0], c[1]);
        else ctx.lineTo(c[0], c[1]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    scaleBar();
  };

  // ---------- Steps.
  /** The best start line with room for the pits, off any bridge (else simply the longest straight). */
  const pickStart = (): number => {
    const r = st.result;
    if (!r?.points.length) return 0;
    const spots = startCandidates(r.points);
    if (!r.problems.length) {
      for (const idx of spots.slice(0, 8)) {
        const t = new Track({ ...def(false), points: startAt(r.points, idx, st.reverse), bridges: drawnBridges(r.points.length, idx, st.reverse) });
        if (t.pit && !startOnBridge(t)) return idx;
      }
    }
    return spots[0] ?? 0;
  };

  const process = (): void => {
    if (st.stroke.length < 2) return;
    st.result = sketchToCircuit(st.stroke, st.length);
    st.reverse = false;
    st.startIdx = pickStart();
    st.zones = [];
    st.zonesSet = false;
  };

  /** Lap distance of the road nearest a canvas point (null if not near the road). */
  const roadAt = (cx: number, cy: number): number | null => {
    const t = track();
    if (!t) return null;
    const [x, y] = toWorld(cx, cy);
    const hit = t.query(x, y);
    if (!hit || Math.abs(hit.d) > SKETCH.width / 2 + 14 / view.s) return null;
    return hit.s;
  };

  const say = (text: string, bad = false): void => {
    note.textContent = text;
    note.classList.toggle('error', bad);
  };

  const sliderRow = (label: string, input: HTMLElement, value: HTMLElement | null = null) => [el('span', {}, label), value ? el('span', { style: 'display:flex;gap:10px;align-items:center' }, input, value) : input];

  const update = (): void => {
    title.replaceChildren(`${st.step}. ${STEP_TITLES[st.step]}`);
    help.textContent = STEP_HELP[st.step];
    dots.replaceChildren(...([1, 2, 3, 4] as Step[]).map((k) => el('span', { class: k === st.step ? 'on' : k < st.step ? 'done' : '' })));
    controls.replaceChildren();
    const t = track();
    if (st.step === 1) {
      const value = el('span', { class: 'value' }, `${(st.length / 1000).toFixed(1)} km`);
      const slider = el('input', { type: 'range', min: String(SKETCH.minLength), max: String(SKETCH.maxLength), step: '100', value: String(st.length) });
      slider.oninput = () => (value.textContent = `${(Number(slider.value) / 1000).toFixed(1)} km`);
      slider.onchange = () => {
        st.length = Number(slider.value);
        process();
        update();
      };
      controls.append(...sliderRow('Lap length (real circuits here: 1.8-4.7 km)', slider, value));
      const r = st.result;
      if (!r) say(st.stroke.length ? '' : 'Tip: a big drawing is easier: use the whole box.');
      else if (r.problems.some((p) => p.kind === 'short')) say("That isn't a loop: draw all the way round, back to where you started.", true);
      else if (r.problems.some((p) => p.kind === 'shallow')) say(`Two parts cross at too flat an angle (red rings): cross more squarely (${SKETCH.minCrossAngle}° or more), so one road goes over the other, not along it.`, true);
      else if (r.problems.some((p) => p.kind === 'bridge')) say("A bridge can't go there (red rings): crossings too close together, or a loop too tight to climb over itself. Spread them out, or make the lap longer.", true);
      else if (r.problems.length) say('Parts of the track run into each other (red rings). Draw them further apart, or make the lap longer.', true);
      else {
        const b = t?.bridges.length ?? 0;
        say(`Looks good: ${(r.length / 1000).toFixed(2)} km${b ? `, ${b} bridge${b === 1 ? '' : 's'}` : ''}. Draw again to start over, or go on.`);
      }
      next.disabled = !t;
    } else if (st.step === 2) {
      const reverse = el('button', { class: 'small', style: 'margin:0', onclick: () => ((st.reverse = !st.reverse), update()) }, st.reverse ? 'Reversed' : 'Reverse');
      const side = el('select', {}, ...['auto', 'left', 'right'].map((v) => el('option', { value: v, selected: v === st.pitSide }, v === 'auto' ? 'Where there is room' : `On the ${v}`)));
      side.onchange = () => {
        st.pitSide = side.value as DrawState['pitSide'];
        update();
      };
      const best = el('button', { class: 'small', style: 'margin:0', onclick: () => ((st.startIdx = pickStart()), update()) }, 'Best spot');
      controls.append(...sliderRow('Driving direction (yellow arrow)', reverse), ...sliderRow('Pit lane', side), ...sliderRow('Start line', best));
      if (!t) say('', false);
      else if (!t.pit) say('No room for a pit lane here: it needs a long straight (and room on one side). Click another straight, or try the other side.', true);
      else if (startOnBridge(t)) say('The grid and the pit lane must be on the ground, away from bridges and the roads under them. Click another straight.', true);
      else say(`Pit lane on the ${t.pit.side > 0 ? 'right' : 'left'}, ${Math.round(t.forwardDistance(t.pit.entry, t.pit.exit))} m long.`);
      next.disabled = !t?.pit || startOnBridge(t);
    } else if (st.step === 3) {
      const auto = el('button', { class: 'small', style: 'margin:0', onclick: () => ((st.zones = autoZones()), (st.zonesSet = true), update()) }, 'Automatic');
      const clear = el('button', { class: 'small', style: 'margin:0', onclick: () => ((st.zones = []), (st.zonesSet = true), update()) }, 'Remove all');
      controls.append(...sliderRow('Zones', el('span', { style: 'display:flex;gap:6px' }, auto, clear)));
      if (t) {
        st.zones.forEach((z, i) => {
          const remove = el('button', { class: 'small', style: 'margin:0', onclick: () => (st.zones.splice(i, 1), update()) }, 'Remove');
          controls.append(...sliderRow(`Zone ${i + 1}: ${Math.round(t.forwardDistance(z.start, z.end))} m`, remove));
        });
      }
      if (!note.classList.contains('error') || !note.textContent) say(st.zones.length ? `${st.zones.length} of ${SKETCH.maxDrsZones} zones.` : 'No DRS zones: drag along a straight to add one.');
      next.disabled = false;
    } else {
      const name = el('input', { type: 'text', value: st.name, maxLength: 40 });
      name.oninput = () => (st.name = name.value);
      const setting = el('select', {}, ...SETTINGS.map((s) => el('option', { value: s.id, selected: s.id === st.setting }, s.name)));
      setting.onchange = () => (st.setting = setting.value);
      const hills = el('select', {}, ...(['flat', 'gentle', 'hilly'] as Hills[]).map((h) => el('option', { value: h, selected: h === st.hills }, h[0].toUpperCase() + h.slice(1))));
      hills.onchange = () => (st.hills = hills.value as Hills);
      controls.append(...sliderRow('Name', name), ...sliderRow('Setting', setting), ...sliderRow('Hills', hills));
      say(t ? `${(t.length / 1000).toFixed(2)} km, ${countCorners(t)} corners, ${st.zones.length} DRS zone${st.zones.length === 1 ? '' : 's'}.` : '');
      next.disabled = false;
    }
    back.textContent = st.step === 1 ? 'Cancel' : 'Back';
    next.textContent = st.step === 4 ? 'Save' : 'Next';
    render();
  };

  /** The zones the game would pick (the longest straights), trimmed to the limits. */
  const autoZones = (): { start: number; end: number }[] => {
    const t = new Track(def(false));
    const out: { start: number; end: number }[] = [];
    for (const z of t.drsZones) {
      const len = Math.min(SKETCH.maxDrsLength, t.forwardDistance(z.start, z.end));
      const zone = { start: z.start, end: (z.start + len) % t.length };
      if (out.length < SKETCH.maxDrsZones && !drsProblem(t, zone, out)) out.push(zone);
    }
    return out;
  };

  back.onclick = () => {
    if (st.step === 1) showTrackDesigner(a);
    else {
      st.step = (st.step - 1) as Step;
      say('');
      update();
    }
  };
  next.onclick = () => {
    if (st.step === 4) {
      const name = st.name.trim() || 'My circuit';
      const out = drawnTrackDef({
        name,
        points: points(),
        bridges: bridges(),
        pit: st.pitSide === 'auto' ? undefined : { side: st.pitSide },
        drsZones: zonesFor(track()!),
        hills: st.hills,
        setting: st.setting,
        seed: st.seed,
      });
      showSaved(a, saveTrack(out).id, out);
      return;
    }
    if (st.step === 2 && !st.zonesSet) st.zones = autoZones();
    st.step = (st.step + 1) as Step;
    say('');
    update();
  };

  // ---------- Pointer input.
  let drawing = false;
  const at = (e: PointerEvent): Pt => {
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const p = at(e);
    if (st.step === 1) {
      drawing = true;
      st.stroke = [p];
      st.result = null;
      say('');
      render();
    } else if (st.step === 2) {
      const r = st.result!;
      const [x, y] = toWorld(p[0], p[1]);
      const pts = points();
      const k = nearestPoint(pts, x, y);
      if (Math.hypot(pts[k][0] - x, pts[k][1] - y) > SKETCH.width + 20 / view.s) return;
      const n = r.points.length;
      st.startIdx = (((st.reverse ? st.startIdx - k : st.startIdx + k) % n) + n) % n;
      update();
    } else if (st.step === 3) {
      const s = roadAt(p[0], p[1]);
      if (s === null) return;
      if (st.zones.length >= SKETCH.maxDrsZones) {
        say(`That's the most: ${SKETCH.maxDrsZones} zones. Remove one first.`, true);
        return;
      }
      drag = { from: s, to: s };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = at(e);
    if (drawing) {
      const last = st.stroke[st.stroke.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2) st.stroke.push(p);
      render();
    } else if (drag) {
      const s = roadAt(p[0], p[1]);
      if (s !== null) drag.to = s;
      render();
    }
  });
  const finish = (): void => {
    if (drawing) {
      drawing = false;
      process();
      update();
    } else if (drag) {
      const t = track()!;
      // Dragged backwards: the zone runs the driving way anyway.
      let { from, to } = drag;
      if (t.forwardDistance(from, to) > t.length / 2) [from, to] = [to, from];
      drag = null;
      const problem = drsProblem(t, { start: from, end: to }, st.zones);
      if (problem) say(problem, true);
      else {
        st.zones.push({ start: from, end: to });
        st.zones.sort((p, q) => p.start - q.start);
        st.zonesSet = true;
        say('');
      }
      update();
    }
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

  show(
    el(
      'div',
      { class: 'screen' },
      el('div', { class: 'card wide draw-card' }, dots, title, help, canvas, note, controls, el('div', { class: 'buttons' }, next, back)),
    ),
  );
  const resize = (): void => {
    if (!canvas.isConnected) {
      window.removeEventListener('resize', resize);
      return;
    }
    // Resizing the box loses the drawing's scale, so a stroke being drawn starts over.
    fit();
    render();
  };
  window.addEventListener('resize', resize);
  fit();
  update();
}

/** Corners: stretches turning tighter than a 120 m radius. */
function countCorners(t: Track): number {
  let count = 0;
  let inCorner = false;
  for (const s of t.samples) {
    const tight = Math.abs(s.curvature) > 1 / 120;
    if (tight && !inCorner) count++;
    inCorner = tight;
  }
  return count;
}

function showSaved(a: DesignerActions, id: string, def: TrackDef): void {
  show(
    el(
      'div',
      { class: 'screen' },
      el(
        'div',
        { class: 'card wide' },
        el('h1', {}, 'Saved: ', el('span', {}, def.name)),
        el('div', { class: 'tt-preview' }, el('div', { class: 'circuit-art' }, circuitSvg(id, def))),
        el('p', { class: 'sub' }, 'Drive it now, or find it later under Draw a track. Online, your friends get the track when the race starts.'),
        el('div', { class: 'buttons' }, ...DRIVE_LABELS.map(([how, label], i) => el('button', { class: i === 0 ? 'primary' : '', onclick: () => a.onDrive(id, how) }, label)), el('button', { onclick: () => showTrackDesigner(a) }, 'My tracks')),
      ),
    ),
  );
}
