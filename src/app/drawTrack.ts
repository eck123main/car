import { Track, type TrackSample } from '../track/track';
import { SETTINGS, SKETCH, crossingsOf, drawnBridges, drawnTrackDef, drsProblem, drsZone, fixSketchSteps, randomSketch, startAt, withCrossroads, type FixedSketch, type Hills, type Pt } from '../track/sketch';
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
  ['practice', 'Drive'],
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

interface DrawState {
  /** The pen's path, in canvas CSS pixels. */
  stroke: Pt[];
  length: number;
  /** The circuit made of it (fixed up where needed), with its start line and pit lane; null while working. */
  fixed: FixedSketch | null;
  name: string;
  setting: string;
  hills: Hills;
  seed: number;
}

const HELP =
  "Draw it in one go, the way you want to race, and finish where you started. Cross over as often as you like: the part you draw later goes over on a bridge, or tap a crossing to make it a crossroads (both roads meet, and cars can too). Anything that doesn't work as drawn gets fixed for you. The start line, pit lane and DRS zones are placed for you.";

function showDrawer(a: DesignerActions): void {
  const st: DrawState = {
    stroke: [],
    length: SKETCH.defaultLength,
    fixed: null,
    name: `My circuit ${savedTracks().length + 1}`,
    // A different look each time (scenery only).
    setting: SETTINGS[Math.floor(Math.random() * SETTINGS.length)].id,
    hills: 'gentle',
    seed: Math.floor(Math.random() * 1000),
  };

  const canvas = el('canvas', { class: 'draw-canvas' });
  const help = el('p', { class: 'sub', style: 'margin-bottom:10px' }, HELP);
  const note = el('p', { class: 'muted draw-note' });
  const controls = el('div', { class: 'settings', style: 'margin-top:12px' });
  const back = el('button', {}, 'Cancel');
  const next = el('button', { class: 'primary' }, 'OK: drive it');
  const save = el('button', {}, 'Save for later');
  const again = el('button', { title: 'Clear the box and draw it again' }, 'Try again');
  const surprise = el('button', { title: 'A random twisty circuit' }, 'Surprise me');

  // ---------- The circuit as it stands (cached: building a Track takes a few ms).
  let cache: { key: string; track: Track } | null = null;
  const points = (): Pt[] => (st.fixed ? startAt(st.fixed.result.points, st.fixed.startIdx) : []);
  const bridges = () => drawnBridges(st.fixed?.result.points.length ?? 1, st.fixed?.startIdx ?? 0, false);
  /** The circuit, once it is drivable. */
  const track = (): Track | null => {
    const f = st.fixed;
    if (!f?.ok) return null;
    const key = `${f.result.length}|${f.startIdx}|${JSON.stringify(f.pit ?? null)}|${JSON.stringify(f.result.crossroads)}`;
    if (cache?.key !== key) cache = { key, track: new Track({ name: st.name, width: SKETCH.width, points: points(), bridges: bridges(), pit: f.pit, crossroads: f.result.crossroads }) };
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

  /** Where the circuit crosses itself (cached per result): the player taps one to switch bridge / crossroads. */
  let crossCache: { of: FixedSketch; list: Pt[] } | null = null;
  const crossList = (): Pt[] => {
    const f = st.fixed;
    if (!f) return [];
    if (crossCache?.of !== f) crossCache = { of: f, list: crossingsOf(f.result.points) };
    return crossCache.list;
  };
  const isLevel = (q: Pt) => (st.fixed?.result.crossroads ?? []).some(([x, y]) => Math.hypot(x - q[0], y - q[1]) < 30);

  /** A tag on each crossing saying what it is (tap to switch); crossroads get a yellow box junction. */
  const drawCrossings = (): void => {
    const t = track();
    if (t) {
      ctx.strokeStyle = '#f2c230';
      ctx.lineWidth = 1.5;
      for (const c of t.crossroads) {
        const box = t.crossroadsBox(c).map(([x, y]) => px(x, y));
        ctx.beginPath();
        box.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.moveTo(box[0][0], box[0][1]);
        ctx.lineTo(box[2][0], box[2][1]);
        ctx.moveTo(box[1][0], box[1][1]);
        ctx.lineTo(box[3][0], box[3][1]);
        ctx.stroke();
      }
    }
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const q of crossList()) {
      const [x, y] = px(q[0], q[1]);
      const level = isLevel(q);
      const label = level ? 'CROSSROADS' : 'BRIDGE';
      const w = ctx.measureText(label).width + 12;
      const ty = y - 22;
      ctx.fillStyle = level ? 'rgba(242, 194, 48, 0.92)' : 'rgba(20, 24, 30, 0.85)';
      ctx.strokeStyle = level ? '#f2c230' : '#c9ccd3';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, ty - 8, w, 16, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = level ? '#1b1b1b' : '#e9ecf1';
      ctx.fillText(label, x, ty + 0.5);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  };

  /** Switch crossings between bridge and crossroads (all of them, or the ones given). */
  const setCrossroads = (level: Pt[]): void => {
    if (!st.fixed) return;
    st.fixed = withCrossroads(st.fixed, level);
    update();
  };
  /** The crossing (or its tag) under a tap, if any. */
  const crossingAt = (x: number, y: number): Pt | null => {
    if (!st.fixed || working || drawing) return null;
    for (const q of crossList()) {
      const [cx, cy] = px(q[0], q[1]);
      if (Math.hypot(cx - x, cy - y) < 18 || (Math.abs(cx - x) < 40 && Math.abs(cy - 22 - y) < 11)) return q;
    }
    return null;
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

  const render = (): void => {
    if (!cssW) fit();
    paper();
    const r = st.fixed?.result;
    if (drawing || !r) {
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
    if (!r.points.length) return;
    const t = track();
    fitView(points());
    if (t) drawTrack(t);
    if (!working) drawCrossings();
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
    scaleBar();
  };

  /**
   * Make the drawing into a circuit, fixing what doesn't work, one step at a time so the page
   * stays responsive (a hard one takes a few seconds). A new drawing cancels it.
   */
  let job = 0;
  let working = false;
  const process = (done?: (f: FixedSketch) => void): void => {
    if (st.stroke.length < 2) return;
    const mine = ++job;
    st.fixed = null;
    working = true;
    const steps = fixSketchSteps(st.stroke, st.length);
    const tick = (): void => {
      if (mine !== job) return;
      const r = steps.next();
      if (r.done) {
        working = false;
        st.fixed = r.value;
        update();
        done?.(r.value);
        return;
      }
      say(`It doesn't quite work as drawn: improvising a fix${'.'.repeat(1 + (r.value % 3))}`);
      setTimeout(tick, 0);
    };
    say('Building your circuit...');
    update();
    setTimeout(tick, 20);
  };

  const say = (text: string, bad = false): void => {
    note.textContent = text;
    note.classList.toggle('error', bad);
  };

  const row = (label: string, input: HTMLElement, value: HTMLElement | null = null) => [el('span', {}, label), value ? el('span', { style: 'display:flex;gap:10px;align-items:center' }, input, value) : input];

  // The controls stay put (so typing a name isn't interrupted); update() only changes the note and buttons.
  const value = el('span', { class: 'value' }, `${(st.length / 1000).toFixed(1)} km`);
  const slider = el('input', { type: 'range', min: String(SKETCH.minLength), max: String(SKETCH.maxLength), step: '100', value: String(st.length) });
  slider.oninput = () => (value.textContent = `${(Number(slider.value) / 1000).toFixed(1)} km`);
  slider.onchange = () => {
    st.length = Number(slider.value);
    process();
    update();
  };
  const name = el('input', { type: 'text', value: st.name, maxLength: 40 });
  name.oninput = () => (st.name = name.value);
  const crossingsPick = el('select', {}, el('option', { value: 'bridge' }, 'Bridges'), el('option', { value: 'crossroads' }, 'Crossroads'), el('option', { value: 'mixed' }, 'Mixed (tap a crossing)'));
  crossingsPick.onchange = () => {
    if (crossingsPick.value === 'mixed') return;
    setCrossroads(crossingsPick.value === 'crossroads' ? crossList() : []);
  };
  const crossingsRow = row('Crossings', crossingsPick);
  controls.append(...row('Lap length', slider, value), ...row('Name', name), ...crossingsRow);

  /** Ready to drive: a loop with no problems, and a straight off any bridge for the start and pits (fixSketch checks). */
  const ready = (): Track | null => {
    const t = track();
    return t?.pit ? t : null;
  };

  const update = (): void => {
    const f = st.fixed;
    const r = f?.result;
    const t = track();
    const ok = ready();
    const gaveUp = " Couldn't fix it automatically: Try again, or draw it bigger and simpler there.";
    if (working) {
      // The note says what is going on.
    } else if (!r) say(st.stroke.length ? '' : 'Tip: a big drawing is easier: use the whole box. Or press Surprise me.');
    else if (r.problems.some((p) => p.kind === 'short')) say("That isn't a loop: draw all the way round, back to where you started.", true);
    else if (r.problems.some((p) => p.kind === 'shallow')) say(`Two parts cross at too flat an angle (red rings).${gaveUp}`, true);
    else if (r.problems.some((p) => p.kind === 'bridge')) say(`A bridge can't go there (red rings): crossings too close together.${gaveUp}`, true);
    else if (r.problems.length) say(`Parts of the track run into each other (red rings).${gaveUp}`, true);
    else if (!ok) say(`It needs a straight somewhere, off any bridge, for the start line and the pit lane.${gaveUp}`, true);
    else {
      const b = t?.bridges.length ?? 0;
      const x = t?.crossroads.length ?? 0;
      const parts = [`${(r.length / 1000).toFixed(2)} km`, b ? `${b} bridge${b === 1 ? '' : 's'}` : '', x ? `${x} crossroads` : ''].filter(Boolean);
      const fixed = f!.fixes.length ? ` Fixed for you: ${f!.fixes.join('; ')}.` : '';
      const tap = b + x ? ' Tap a crossing to switch bridge / crossroads.' : '';
      say(`Looks good: ${parts.join(', ')}.${fixed}${tap} Press OK to drive it, or Try again.`);
    }
    next.disabled = save.disabled = !ok;
    // The crossings setting: only when there are some, showing what they are now.
    const all = crossList();
    const levels = all.filter(isLevel).length;
    for (const e of crossingsRow) e.style.display = all.length && !working ? '' : 'none';
    crossingsPick.value = levels === 0 ? 'bridge' : levels === all.length ? 'crossroads' : 'mixed';
    render();
  };

  /** Save it, with DRS zones on the longest straights (trimmed to the real limits). */
  const saveNow = (): string => {
    const t = ready()!;
    const zones: { start: number; end: number }[] = [];
    for (const z of t.drsZones) {
      const len = Math.min(SKETCH.maxDrsLength, t.forwardDistance(z.start, z.end));
      const zone = { start: z.start, end: (z.start + len) % t.length };
      if (zones.length < SKETCH.maxDrsZones && !drsProblem(t, zone, zones)) zones.push(zone);
    }
    const def = drawnTrackDef({
      name: st.name.trim() || 'My circuit',
      points: points(),
      bridges: bridges(),
      pit: st.fixed?.pit,
      crossroads: st.fixed?.result.crossroads,
      drsZones: zones.map((z) => drsZone(t, z.start, z.end)),
      hills: st.hills,
      setting: st.setting,
      seed: st.seed,
    });
    return saveTrack(def).id;
  };
  back.onclick = () => {
    job++;
    showTrackDesigner(a);
  };
  again.onclick = () => {
    job++;
    working = false;
    st.stroke = [];
    st.fixed = null;
    say('');
    update();
  };
  /** A random circuit; a few goes until one works. */
  surprise.onclick = () => {
    if (!cssW) fit();
    let tries = 0;
    const go = (): void => {
      tries++;
      st.stroke = randomSketch(cssW, cssH);
      st.name = name.value = `Surprise ${Math.floor(Math.random() * 900) + 100}`;
      // Long enough for something twisty.
      st.length = 3000 + Math.round(Math.random() * 8) * 100;
      slider.value = String(st.length);
      value.textContent = `${(st.length / 1000).toFixed(1)} km`;
      process((f) => {
        // Keep rolling until it works, and has a bridge or two if it can.
        const t = track();
        if (tries < 6 && (!f.ok || (tries < 4 && !t?.bridges.length))) go();
        // Half the time its crossings are crossroads (if it still works that way).
        else if (f.ok && t?.bridges.length && Math.random() < 0.5) {
          const level = withCrossroads(f, crossList());
          if (level.ok) {
            st.fixed = level;
            update();
          }
        }
      });
    };
    go();
  };
  save.onclick = () => {
    if (ready()) {
      saveNow();
      showTrackDesigner(a);
    }
  };
  next.onclick = () => {
    if (ready()) a.onDrive(saveNow(), 'practice');
  };

  // ---------- Pointer input.
  let drawing = false;
  const at = (e: PointerEvent): Pt => {
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };
  canvas.addEventListener('pointerdown', (e) => {
    const [tx, ty] = at(e);
    const hitCrossing = crossingAt(tx, ty);
    if (hitCrossing) {
      const level = st.fixed!.result.crossroads;
      setCrossroads(isLevel(hitCrossing) ? level.filter(([x, y]) => Math.hypot(x - hitCrossing[0], y - hitCrossing[1]) >= 30) : [...level, hitCrossing]);
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    drawing = true;
    job++;
    working = false;
    st.stroke = [at(e)];
    st.fixed = null;
    say('');
    render();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const p = at(e);
    const last = st.stroke[st.stroke.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2) st.stroke.push(p);
    render();
  });
  const finish = (): void => {
    if (!drawing) return;
    drawing = false;
    process();
    update();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

  show(
    el(
      'div',
      { class: 'screen' },
      el('div', { class: 'card wide draw-card' }, el('h1', {}, 'Draw your ', el('span', {}, 'circuit')), help, canvas, note, controls, el('div', { class: 'buttons' }, next, save, again, surprise, back)),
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
