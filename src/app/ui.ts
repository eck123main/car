import { JOURNEY_ID, type OpenRoadMap } from '../sim/openRoad/biomes';
import type { LobbyState, NetInfo } from '../net/protocol';
import { DIFFICULTIES, type Difficulty } from '../sim/ai/botDriver';
import { ALL_COMPOUNDS, COMPOUNDS, tyreLife, type Compound } from '../sim/tyres';
import { formatLapTime } from '../render/hud';
import { playerId, type Leaderboard } from '../net/leaderboard';
import { passwordOk, passwordRules, usernameProblem, type AccountService } from '../net/accounts';
import { pingColor, pingText } from '../render/ping';
import { SHORT_RACE_LAPS, type GameMode, type RaceSettings, type Standing, type Weather } from '../sim/session';

const MODES: Record<GameMode, string> = {
  classic: 'F1 race',
  party: 'Party: item boxes (E to use)',
};
import type { RaceWorld } from '../sim/world';
import { MEDAL_COLORS, MEDAL_NAMES, MEDALS, medalFor, medalTimes, type Medal } from '../sim/medals';
import { settings, updateSettings, type Settings } from './settings';
import { wallet } from '../net/wallet';
import { skinDef } from '../cosmetics/skins';
import { circuitSvg, icon, randomTrack } from './home';
import { boardKey, CAR_CLASS_ORDER, CAR_CLASSES, type CarClassId } from '../sim/carClass';
import { drawCar } from '../render/drawCar';
import { REAL_TRACK_IDS, TRACKS } from '../tracks';
import { savedTrackDef } from '../tracks/drawn';
import { lengthKey } from '../track/fullLength';

const root = document.getElementById('ui') as HTMLDivElement;

type ElProps<K extends keyof HTMLElementTagNameMap> = Omit<Partial<HTMLElementTagNameMap[K]>, 'style'> & {
  class?: string;
  style?: string;
};

/** Tiny element builder. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps<K> = {} as ElProps<K>,
  ...children: (Node | string | null)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { class: cls, style, ...rest } = props;
  if (cls) e.className = cls;
  if (style) e.style.cssText = style;
  Object.assign(e, rest);
  for (const c of children) if (c !== null) e.append(c);
  return e;
}

export function show(screen: HTMLElement): void {
  root.replaceChildren(screen);
}

/** A coin: a small gold disc, then the amount. */
export function coins(n: number): HTMLElement {
  return el('span', { class: 'coins' }, el('i', { class: 'coin' }), n.toLocaleString('en-US'));
}

export function clearUi(): void {
  root.replaceChildren();
}

const CONTROLS: [string, string][] = [
  ['WASD / Arrows', 'Drive'],
  ['Mouse', 'Click the track to drive with the mouse: steer towards the cursor, left button throttle, right brake, middle DRS'],
  ['Space', 'DRS (in DRS zones; one press opens it)'],
  ['Shift (hold)', 'ERS boost'],
  ['P', 'Pit limiter'],
  ['1-5', 'Tyres for your next stop (S, M, H, Inter, Wet)'],
  ['C', 'Camera: fixed map or rotating (you always drive up)'],
  ['← / →', 'Spectating: switch driver (after your qualifying lap, once you finish, or joining late)'],
  ['R / Enter', 'Time trial: restart the lap from the start'],
  ['G', 'Time trial: switch ghost (top players, your best, off)'],
  ['L', 'Ideal racing line on / off: green full throttle, yellow hold the corner, red brake'],
  ['V', 'Test the first-person 3D view; C then changes camera, M mirror on/off, hold Q to look behind'],
  ['F, T, N, H', 'Open road: autopilot, time of day, music, hide the display'],
  ['Esc', 'Menu'],
  ['Controller', 'Xbox-style: RT throttle, LT brake, left stick steer, A DRS, X ERS (hold), B item, Y camera, RB reset / restart lap, LB look behind, View ready, Menu menu, left stick click 3D view, right stick click pit limiter, D-pad switch driver. In menus: D-pad or stick to move, A select, B back'],
];

function controlsHelp(): HTMLElement {
  const box = el('div', { class: 'keys muted' });
  for (const [k, v] of CONTROLS) box.append(el('b', {}, k), el('span', {}, v));
  return box;
}

/** Sound and HUD options; changes apply (and are remembered) straight away. */
function settingsPanel(): HTMLElement {
  const box = el('div', { class: 'settings' });
  const s = settings();
  const check = (label: string, key: keyof Omit<Settings, 'volume' | 'tc'>) => {
    const input = el('input', { type: 'checkbox', checked: s[key], onchange: () => updateSettings({ [key]: input.checked }) });
    box.append(el('span', {}, label), input);
  };
  check('Sound', 'sound');
  const volume = el('input', {
    type: 'range',
    min: '0',
    max: '100',
    value: String(Math.round(s.volume * 100)),
    oninput: () => updateSettings({ volume: Number(volume.value) / 100 }),
  });
  box.append(el('span', {}, 'Volume'), volume);
  check('Engine, wind and tyre sounds', 'engine');
  check('DRS, ERS and start light beeps', 'effects');
  check('Big live delta (top centre)', 'delta');
  check('Ideal racing line: green throttle, yellow hold, red brake (L)', 'idealLine');
  check('Auto ERS: deploys by itself where it gains the most time', 'autoErs');
  check('Auto DRS: opens by itself wherever it is allowed', 'autoDrs');
  check('3D view: head moves with g-forces, camera and wheel shake on kerbs and hits', 'headMotion');
  const tc = el(
    'select',
    { onchange: () => updateSettings({ tc: Number(tc.value) }) },
    ...[
      ['2', 'High'],
      ['1', 'Low'],
      ['0', 'Off'],
    ].map(([v, label]) => el('option', { value: v, selected: s.tc === Number(v) }, label)),
  );
  box.append(el('span', {}, 'Traction control, GT3 / Hypercar / Drift (low: more wheelspin; Drift: off for big slides)'), tc);
  check('Stability assist, GT3 / Hypercar / Drift (off: loose and oversteery, can spin)', 'assist');
  return box;
}

const NAME_KEY = 'f1td.name';

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Remembering the name is a convenience only.
  }
}

export interface WelcomeActions {
  joining: boolean;
  onJoin: (name: string) => void;
  onHost: (name: string) => void;
  onBots: (name: string) => void;
  /** Party mode (item boxes) against bots. */
  onParty: (name: string) => void;
  onPractice: (name: string) => void;
  /** Open road: endless calm driving through nature. */
  onOpenRoad: (name: string) => void;
  /** Draw your own circuit, then drive it. */
  onDraw: (name: string) => void;
  /** Time trial, on this track if given. */
  onTimeTrial: (name: string, track?: string) => void;
  /** For the lap record shown under the circuit on the welcome screen. */
  board: Leaderboard;
  /** Coins, skins and medals. */
  onGarage: () => void;
  /** Accounts, if this build has a database. */
  accounts: AccountService | null;
  /** Show this screen again (after signing in or out). */
  onBack: () => void;
}

/** First screen: enter a name (or sign in), then join (from an invite link), host, or practise. */
export function showWelcome(a: WelcomeActions): void {
  const account = a.accounts?.account() ?? null;
  const name = el('input', { type: 'text', class: 'big', placeholder: 'Your name', maxLength: 16, value: savedName() });
  const go = (fn: (n: string) => void) => () => {
    if (account) {
      fn(account.username);
      return;
    }
    const n = name.value.trim();
    if (!n) {
      name.focus();
      return;
    }
    saveName(n);
    fn(n);
  };
  /** A big mode tile: icon, title and one line on what it is. */
  const tile = (ic: Parameters<typeof icon>[0], title: string, text: string, onclick: () => void, cls = '') =>
    el('button', { class: `tile ${cls}`, onclick }, icon(ic), el('b', {}, title), el('small', {}, text));
  const buttons = a.joining
    ? [tile('link', 'Join lobby', "Your friend's race is waiting", go(a.onJoin), 'primary')]
    : [
        tile('link', 'Create lobby', 'Host a race weekend and send friends the link', go(a.onHost), 'primary'),
        tile('bots', 'Race bots', 'Quali and a race against 5 bots', go(a.onBots)),
        tile('party', 'Party race', 'Item boxes, rockets and chaos', go(a.onParty)),
        tile('clock', 'Time trial', 'Chase the global leaderboard and medals', go(a.onTimeTrial)),
        tile('practice', 'Practice', 'Alone on track, no pressure', go(a.onPractice)),
        tile('road', 'Open road', 'No track, no timer: an endless calm drive', go(a.onOpenRoad)),
        tile('pen', 'Draw a track', 'Sketch your own circuit, then race it', go(a.onDraw)),
        tile('garage', 'Garage', 'Daily rewards, skins and medals', a.onGarage, 'wide'),
      ];
  name.addEventListener('keydown', (e) => e.key === 'Enter' && buttons[0].click());
  const service = a.accounts;
  let accountBar: HTMLElement | null = null;
  if (service && account) {
    // Coin balance, with a dot when today's reward or spin is waiting (filled in once loaded).
    const purse = el('button', { class: 'small purse', title: 'Garage', onclick: a.onGarage });
    purse.hidden = true;
    wallet()
      ?.get()
      .then((w) => {
        purse.replaceChildren(coins(w.coins), w.canClaim || w.canSpin ? el('span', { class: 'badge-dot', title: 'Daily reward waiting' }) : '');
        purse.hidden = false;
      })
      .catch(() => {});
    accountBar = el(
      'div',
      { class: 'account-bar' },
      el('span', {}, 'Signed in as ', el('b', {}, account.username)),
      purse,
      el('button', { class: 'small', onclick: () => showAccount(service, a.onBack) }, 'Account'),
    );
  } else if (service) {
    accountBar = el(
      'div',
      { class: 'account-bar' },
      el('span', { class: 'muted' }, 'Playing as a guest'),
      el('button', { class: 'small', onclick: () => showSignIn(service, a.onBack) }, 'Sign in'),
      el('button', { class: 'small', onclick: () => showSignUp(service, a.onBack) }, 'Create account'),
    );
  }
  const showcase = circuitShowcase(a.board, (track) => go((n) => a.onTimeTrial(n, track))());
  show(
    el(
      'div',
      { class: 'screen home' },
      el(
        'div',
        { class: 'home-grid' },
        el(
          'header',
          { class: 'hero' },
          el('div', { class: 'wordmark' }, el('span', { class: 'f1' }, 'F1'), el('span', {}, 'Top-Down')),
          a.joining ? el('p', { class: 'tagline' }, "You've been invited to a race.") : null,
          showcase,
        ),
        el(
          'main',
          { class: 'home-panel' },
          accountBar,
          account ? null : el('label', { class: 'field' }, el('span', {}, 'Driver name'), name),
          el('div', { class: 'tiles' }, ...buttons),
          el('details', {}, el('summary', {}, 'Settings'), settingsPanel()),
          el('details', {}, el('summary', {}, 'Controls'), controlsHelp()),
          el(
            'details',
            {},
            el('summary', {}, 'Credits'),
            el('p', { class: 'hint' }, 'Circuit shapes: bacinger/f1-circuits (MIT) and OpenStreetMap. Trees, woods and heights: © OpenStreetMap contributors (ODbL), SRTM and USGS. Car models: see models/CREDITS.md.'),
          ),
        ),
      ),
    ),
  );
  if (!account) name.focus();
}

/** Circuits A-Z, as the menus list them. */
const SHOWCASE_TRACKS = [...REAL_TRACK_IDS].sort((x, y) => TRACKS[x].name.localeCompare(TRACKS[y].name));

/**
 * The welcome screen's circuit: a real track with a pack of cars lapping it. Browse with the
 * arrows (buttons or keys) or a click; shows the lap record and your best, and drives it in
 * time trial.
 */
function circuitShowcase(board: Leaderboard, onDrive: (track: string) => void): HTMLElement {
  let index = SHOWCASE_TRACKS.indexOf(randomTrack());
  const art = el('div', { class: 'circuit-art', title: 'Next circuit' });
  const name = el('div', { class: 'circuit-name' });
  const count = el('span', { class: 'circuit-count' });
  const record = el('div', { class: 'circuit-stats' });
  const records = new Map<string, Promise<{ record: string; mine: string }>>();
  const stats = (id: string) => {
    let p = records.get(id);
    if (!p) {
      const me = playerId();
      p = board.top(id, 50).then((rows) => {
        const mine = rows.find((r) => r.player === me);
        return {
          record: rows[0] ? `${formatLapTime(rows[0].time)} · ${rows[0].name}` : 'No laps yet: set the first',
          mine: mine ? formatLapTime(mine.time) : '–',
        };
      });
      records.set(id, p);
    }
    return p;
  };
  const stat = (label: string, value: string) => el('div', {}, el('span', {}, label), el('b', {}, value));
  const render = () => {
    const id = SHOWCASE_TRACKS[index];
    art.replaceChildren(circuitSvg(id));
    art.classList.remove('enter');
    void art.offsetWidth; // restart the fade-in
    art.classList.add('enter');
    name.textContent = TRACKS[id].name;
    count.textContent = `${index + 1} / ${SHOWCASE_TRACKS.length}`;
    record.replaceChildren(stat('Lap record', '…'), stat('Your best', '…'));
    stats(id)
      .then((s) => SHOWCASE_TRACKS[index] === id && record.replaceChildren(stat('Lap record', s.record), stat('Your best', s.mine)))
      .catch(() => SHOWCASE_TRACKS[index] === id && record.replaceChildren(stat('Lap record', 'Leaderboard offline')));
  };
  const step = (by: number) => {
    index = (index + by + SHOWCASE_TRACKS.length) % SHOWCASE_TRACKS.length;
    render();
  };
  art.addEventListener('click', () => step(1));
  const box = el(
    'section',
    { class: 'showcase' },
    art,
    el(
      'div',
      { class: 'circuit-bar' },
      el('button', { class: 'arrow', title: 'Previous circuit', onclick: () => step(-1) }, '‹'),
      el('div', { class: 'circuit-title' }, el('span', { class: 'circuit-label' }, 'Circuit ', count), name),
      el('button', { class: 'arrow', title: 'Next circuit', onclick: () => step(1) }, '›'),
      el('button', { class: 'drive', onclick: () => onDrive(SHOWCASE_TRACKS[index]) }, 'Drive it ', el('span', {}, '→')),
    ),
    record,
  );
  // Left / right browse the circuits (not while typing a name).
  const keys = (e: KeyboardEvent) => {
    if (!box.isConnected) return document.removeEventListener('keydown', keys);
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  };
  document.addEventListener('keydown', keys);
  render();
  return box;
}

/** A labelled input for the account forms. */
function field(label: string, input: HTMLInputElement): HTMLElement {
  return el('label', { class: 'field' }, el('span', {}, label), input);
}

/** Live checklist of the password rules. Returns whether they're all met. */
function rulesList(password: HTMLInputElement, confirm: HTMLInputElement): { box: HTMLElement; update: () => boolean } {
  const box = el('ul', { class: 'rules' });
  const update = () => {
    const rules = [...passwordRules(password.value), { text: 'Both passwords match', ok: password.value !== '' && password.value === confirm.value }];
    box.replaceChildren(...rules.map((r) => el('li', { class: r.ok ? 'ok' : '' }, `${r.ok ? '✓' : '•'} ${r.text}`)));
    return rules.every((r) => r.ok);
  };
  update();
  return { box, update };
}

/** An account form: runs `submit`, showing its error if it fails. */
function accountForm(button: HTMLButtonElement, error: HTMLElement, submit: () => Promise<void>, ...children: (Node | null)[]): HTMLFormElement {
  return el(
    'form',
    {
      onsubmit: async (e: Event) => {
        e.preventDefault();
        if (button.disabled) return;
        button.disabled = true;
        error.textContent = '';
        try {
          await submit();
        } catch (err) {
          error.textContent = (err as Error).message;
          button.disabled = false;
        }
      },
    },
    ...children,
  );
}

export function card(title: string, sub: string, ...children: (Node | null)[]): HTMLElement {
  return el('div', { class: 'screen' }, el('div', { class: 'card' }, el('h1', {}, title), el('p', { class: 'sub' }, sub), ...children));
}

/** Sign in with a username and password. */
export function showSignIn(service: AccountService, onDone: () => void): void {
  const user = el('input', { type: 'text', autocomplete: 'username', maxLength: 16, required: true });
  const pass = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const error = el('p', { class: 'error' });
  const submit = el('button', { class: 'primary', type: 'submit' }, 'Sign in');
  const form = accountForm(
    submit,
    error,
    async () => {
      await service.signIn(user.value.trim(), pass.value);
      onDone();
    },
    field('Username', user),
    field('Password', pass),
    error,
    el('div', { class: 'buttons' }, submit, el('button', { type: 'button', onclick: onDone }, 'Back')),
  );
  show(
    card(
      'Sign in',
      'Your time trial laps are saved under your account, on any device.',
      form,
      el('p', { class: 'muted' }, "Forgot your password? Accounts have no email, so it can't be reset. You can make a new account."),
    ),
  );
  user.focus();
}

/** Make an account: username and password (with rules), then a reminder to save the password. */
export function showSignUp(service: AccountService, onDone: () => void): void {
  const user = el('input', { type: 'text', autocomplete: 'username', maxLength: 16, required: true, value: savedName() });
  const pass = el('input', { type: 'password', autocomplete: 'new-password', required: true });
  const confirm = el('input', { type: 'password', autocomplete: 'new-password', required: true });
  const userNote = el('p', { class: 'muted' });
  const error = el('p', { class: 'error' });
  const submit = el('button', { class: 'primary', type: 'submit' }, 'Create account');
  const rules = rulesList(pass, confirm);
  const check = () => {
    const problem = usernameProblem(user.value.trim());
    userNote.textContent = problem && user.value ? `Username: ${problem}` : '';
    submit.disabled = !rules.update() || problem !== null;
  };
  for (const i of [user, pass, confirm]) i.addEventListener('input', check);
  check();
  const form = accountForm(
    submit,
    error,
    async () => {
      const acc = await service.signUp(user.value.trim(), pass.value);
      showSavePassword(acc.username, pass.value, onDone);
    },
    field('Username', user),
    userNote,
    field('Password', pass),
    field('Confirm password', confirm),
    rules.box,
    error,
    el('div', { class: 'buttons' }, submit, el('button', { type: 'button', onclick: onDone }, 'Back')),
  );
  show(card('Create account', 'Just a username and a password, no email. Your username is your name on the leaderboard.', form));
  user.focus();
}

/**
 * Shown right after a password is set: it can't be reset, so the player has to confirm they
 * saved it before going on.
 */
function showSavePassword(username: string, password: string, onDone: () => void): void {
  const shown = el('input', { type: 'password', readOnly: true, value: password });
  const reveal = el(
    'button',
    {
      type: 'button',
      onclick: () => {
        shown.type = shown.type === 'password' ? 'text' : 'password';
        reveal.textContent = shown.type === 'password' ? 'Show' : 'Hide';
      },
    },
    'Show',
  );
  const copy = el(
    'button',
    {
      type: 'button',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(password);
          copy.textContent = 'Copied';
        } catch {
          shown.type = 'text';
          shown.select();
        }
      },
    },
    'Copy',
  );
  const cont = el('button', { class: 'primary', disabled: true, onclick: onDone }, 'Continue');
  const saved = el('input', { type: 'checkbox', onchange: () => (cont.disabled = !saved.checked) });
  show(
    card(
      'Save your password now',
      `Account: ${username}`,
      el(
        'div',
        { class: 'warn' },
        el('b', {}, 'Important: '),
        'accounts have no email, so a forgotten password can NOT be reset or recovered. ' +
          'Write it down or save it in your password manager before you go on.',
      ),
      el('div', { class: 'invite', style: 'margin-top:14px' }, shown, reveal, copy),
      el('label', { class: 'confirm' }, saved, 'I have saved my password somewhere safe'),
      el('div', { class: 'buttons' }, cont),
    ),
  );
}

/** Signed in: change the password or sign out. */
export function showAccount(service: AccountService, onDone: () => void): void {
  const acc = service.account();
  if (!acc) {
    onDone();
    return;
  }
  // Hidden, so a password manager knows which account the new password is for.
  const user = el('input', { type: 'text', autocomplete: 'username', value: acc.username, readOnly: true, style: 'display:none' });
  const old = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const pass = el('input', { type: 'password', autocomplete: 'new-password', required: true });
  const confirm = el('input', { type: 'password', autocomplete: 'new-password', required: true });
  const error = el('p', { class: 'error' });
  const submit = el('button', { class: 'primary', type: 'submit' }, 'Change password');
  const rules = rulesList(pass, confirm);
  const check = () => (submit.disabled = !rules.update() || old.value === '');
  for (const i of [old, pass, confirm]) i.addEventListener('input', check);
  check();
  const form = accountForm(
    submit,
    error,
    async () => {
      if (!passwordOk(pass.value)) return;
      await service.changePassword(old.value, pass.value);
      showSavePassword(acc.username, pass.value, onDone);
    },
    user,
    field('Current password', old),
    field('New password', pass),
    field('Confirm new password', confirm),
    rules.box,
    error,
    el('div', { class: 'buttons' }, submit),
  );
  const signOut = async () => {
    await service.signOut();
    onDone();
  };
  show(
    card(
      acc.username,
      'Time trial laps you set while signed in are saved under this name.',
      el('h2', {}, 'Change password'),
      form,
      el('div', { class: 'buttons' }, el('button', { onclick: signOut }, 'Sign out'), el('button', { onclick: onDone }, 'Back')),
    ),
  );
}

export function showMessage(title: string, text: string, button?: { label: string; onClick: () => void }): void {
  show(
    el(
      'div',
      { class: 'screen' },
      el(
        'div',
        { class: 'card' },
        el('h1', {}, title),
        el('p', { class: 'sub' }, text),
        button ? el('div', { class: 'buttons' }, el('button', { class: 'primary', onclick: button.onClick }, button.label)) : null,
      ),
    ),
  );
}

export interface LobbyView {
  lobby: LobbyState;
  meId: string;
  isHost: boolean;
  inviteLink: string;
  tracks: { id: string; name: string }[];
  onSettings: (changes: Partial<RaceSettings>) => void;
  onStart: () => void;
  onLeave: () => void;
  /** Host only. */
  onAddBot?: (difficulty: Difficulty) => void;
  onRemoveBot?: (id: string) => void;
}

const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

const WEATHER: Record<Weather, string> = {
  dry: 'Dry',
  wet: 'Wet',
  rain: 'Rain later',
  drying: 'Wet, drying out',
};

/**
 * Show each player's ping in the lobby, in place (no re-render, so an open menu stays open).
 * "relayed" means WebRTC couldn't link the two browsers directly and goes through a relay
 * server, often far away: the usual reason for a high ping between players who live close.
 */
export function updateLobbyNet(net: readonly NetInfo[]): void {
  let relayed = false;
  for (const span of root.querySelectorAll<HTMLElement>('.players .ping')) {
    const info = net.find((n) => n.id === span.dataset.net);
    span.textContent = pingText(info, true) ?? '';
    span.style.color = info?.relayed ? '#ff8a00' : info && info.ping !== null ? pingColor(info.ping) : '';
    if (info?.relayed) relayed = true;
  }
  const note = root.querySelector('.net-note');
  if (note) {
    note.textContent = relayed
      ? 'Relayed = no direct link between your browsers, so traffic goes via a relay server and ping is higher. Usually a strict router or network on one side.'
      : '';
  }
}

/** The lobby: players, invite link, and race settings (editable by the host only). */
export function showLobby(v: LobbyView): void {
  const s = v.lobby.settings;
  const players = el('ul', { class: 'players' });
  for (const p of v.lobby.players) {
    const skin = skinDef(p.skin);
    const li = el(
      'li',
      {},
      el('span', { class: 'dot', style: `background:${p.color}` }),
      el('span', {}, p.name),
      skin?.livery ? el('span', { class: 'muted', title: 'Car skin' }, skin.name) : null,
    );
    if (p.host) li.append(el('span', { class: 'tag' }, 'HOST'));
    if (p.id === v.meId) li.append(el('span', { class: 'tag you' }, 'YOU'));
    if (p.bot) {
      li.append(el('span', { class: 'tag bot' }, `BOT · ${DIFFICULTY_NAMES[p.bot]}`));
      if (v.isHost && v.onRemoveBot) {
        const remove = v.onRemoveBot;
        li.append(el('button', { class: 'small', title: 'Remove bot', onclick: () => remove(p.id) }, '✕'));
      }
    }
    if (!p.host && !p.bot) {
      // Filled in (and kept up to date) by updateLobbyNet.
      const ping = el('span', { class: 'ping' });
      ping.dataset.net = p.id;
      li.append(ping);
    }
    players.append(li);
  }
  let botControls: HTMLElement | null = null;
  if (v.isHost && v.onAddBot) {
    const add = v.onAddBot;
    const pick = el('select', {});
    for (const d of DIFFICULTIES) pick.add(new Option(DIFFICULTY_NAMES[d], d, false, d === 'medium'));
    const full = v.lobby.players.length >= 10;
    botControls = el(
      'div',
      { class: 'buttons' },
      pick,
      el('button', { disabled: full, onclick: () => add(pick.value as Difficulty) }, full ? 'Lobby full' : 'Add bot'),
    );
  }

  const link = el('input', { type: 'text', readOnly: true, value: v.inviteLink });
  const copy = el('button', {
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(v.inviteLink);
        copy.textContent = 'Copied';
      } catch {
        link.select();
      }
    },
  }, 'Copy');

  const settings = el('div', { class: 'settings' });
  const row = (label: string, control: HTMLElement | string) =>
    settings.append(el('span', {}, label), typeof control === 'string' ? el('span', { class: 'value' }, control) : control);
  const trackName = v.tracks.find((t) => t.id === s.trackId)?.name ?? s.trackId;

  if (v.isHost) {
    const mode = el('select', { onchange: () => v.onSettings({ mode: mode.value as GameMode }) });
    for (const [id, label] of Object.entries(MODES)) mode.add(new Option(label, id, false, id === s.mode));
    const track = el('select', { onchange: () => v.onSettings({ trackId: track.value }) });
    for (const t of v.tracks) track.add(new Option(t.name, t.id, false, t.id === s.trackId));
    const laps = el('input', {
      type: 'number',
      min: '1',
      max: '50',
      value: String(s.laps),
      style: 'width:80px',
      onchange: () => v.onSettings({ laps: Math.max(1, Math.min(50, Math.round(Number(laps.value)) || 1)) }),
    });
    const weather = el('select', { onchange: () => v.onSettings({ weather: weather.value as Weather }) });
    for (const [id, label] of Object.entries(WEATHER)) weather.add(new Option(label, id, false, id === s.weather));
    const quali = el('input', { type: 'checkbox', checked: s.qualifying, onchange: () => v.onSettings({ qualifying: quali.checked }) });
    const stop = el('input', { type: 'checkbox', checked: s.mandatoryStop, onchange: () => v.onSettings({ mandatoryStop: stop.checked }) });
    const sc = el('input', { type: 'checkbox', checked: s.safetyCar, onchange: () => v.onSettings({ safetyCar: sc.checked }) });
    const wear = el('input', { type: 'checkbox', checked: s.tyreWear, onchange: () => v.onSettings({ tyreWear: wear.checked }) });
    const ghost = el('input', { type: 'checkbox', checked: s.noContact, onchange: () => v.onSettings({ noContact: ghost.checked }) });
    const gap = el('select', { onchange: () => v.onSettings({ releaseGap: Number(gap.value) }) });
    for (const g of [10, 15]) gap.add(new Option(`${g} s`, String(g), false, g === s.releaseGap));
    const cars = el('select', { onchange: () => v.onSettings({ carClass: cars.value as CarClassId }) });
    for (const id of CAR_CLASS_ORDER) cars.add(new Option(CAR_CLASSES[id].name, id, false, id === s.carClass));
    row('Mode', mode);
    row('Cars (everyone drives the same)', cars);
    row('Track', track);
    row('Laps', laps);
    row('Weather', weather);
    row('Qualifying (1 timed lap)', quali);
    row('Qualifying gap between cars', gap);
    row('Mandatory pit stop (dry)', stop);
    row('Safety car (after big crashes)', sc);
    row(`Tyre wear (off under ${SHORT_RACE_LAPS} laps without a stop)`, wear);
    row('No contact (cars pass through)', ghost);
  } else {
    row('Mode', MODES[s.mode] ?? MODES.classic);
    row('Cars', CAR_CLASSES[s.carClass]?.name ?? CAR_CLASSES.f1.name);
    row('Track', trackName);
    row('Laps', String(s.laps));
    row('Weather', WEATHER[s.weather]);
    row('Qualifying', s.qualifying ? `Yes, ${s.releaseGap} s apart` : 'No (grid in join order)');
    row('Mandatory pit stop', s.mandatoryStop ? 'Yes' : 'No');
    row('Safety car', s.safetyCar ? 'Yes' : 'No');
    row('Tyre wear', s.tyreWear ? 'Yes' : 'No');
    row('No contact', s.noContact ? 'Yes' : 'No');
  }

  const start = el('button', { class: 'primary', onclick: v.onStart }, 'Start');
  show(
    el(
      'div',
      { class: 'screen' },
      el(
        'div',
        { class: 'card wide lobby' },
        el('h1', {}, 'Lobby'),
        el(
          'p',
          { class: 'sub' },
          !v.isHost ? 'Waiting for the host to start…' : v.inviteLink ? 'Send your friends the link, add bots if you like, then start.' : 'Add some bots, pick the race settings, then start.',
        ),
        el(
          'div',
          { class: 'lobby-cols' },
          el(
            'div',
            {},
            el('h2', {}, `Drivers (${v.lobby.players.length}/10)`),
            players,
            el('p', { class: 'sub net-note' }),
            botControls,
            v.inviteLink ? el('h2', {}, 'Invite link') : null,
            v.inviteLink ? el('div', { class: 'invite' }, link, copy) : null,
          ),
          el(
            'div',
            {},
            (TRACKS[s.trackId] ?? savedTrackDef(s.trackId))
              ? el(
                  'div',
                  { class: 'tt-preview' },
                  el('div', { class: 'circuit-art' }, circuitSvg(s.trackId, TRACKS[s.trackId] ?? savedTrackDef(s.trackId))),
                  el('div', { class: 'circuit-title' }, el('span', { class: 'circuit-label' }, `${s.laps} lap${s.laps === 1 ? '' : 's'}`), el('div', { class: 'circuit-name' }, trackName)),
                )
              : null,
            el('h2', {}, 'Race'),
            settings,
          ),
        ),
        el('div', { class: 'buttons' }, v.isHost ? start : null, el('button', { onclick: v.onLeave }, 'Leave')),
      ),
    ),
  );
}

export interface ResultsView {
  standings: Standing[];
  world: RaceWorld;
  meId: string;
  isHost: boolean;
  /** Host: back to lobby. Others wait for the host. */
  onContinue?: () => void;
  /** Host: race again with everyone, same settings. */
  onPlayAgain?: () => void;
  /** Watch the last lap again, in 3D. */
  onReplay?: () => void;
  /** The race's biggest moment, in slow motion. */
  onMoment?: () => void;
  onLeave: () => void;
}

export function showResults(v: ResultsView): void {
  const table = el('table', { class: 'results' });
  table.append(
    el('tr', {}, ...['Pos', 'Driver', 'Time', 'Best lap', 'Pen.'].map((h) => el('th', {}, h))),
  );
  const leader = v.standings[0];
  for (const s of v.standings) {
    const r = v.world.racer(s.id);
    if (!r) continue;
    let time = '';
    if (s.status === 'dnf') time = 'DNF';
    else if (s.totalTime !== null && s === leader) time = formatLapTime(s.totalTime);
    else if (s.lapsDown > 0) time = `+${s.lapsDown} lap${s.lapsDown > 1 ? 's' : ''}`;
    else if (s.totalTime !== null && leader.totalTime !== null) time = `+${(s.totalTime - leader.totalTime).toFixed(3)}`;
    else time = `${s.laps} laps`;
    const tr = el(
      'tr',
      { class: s.id === v.meId ? 'me' : '' },
      el('td', {}, String(s.position)),
      el('td', {}, el('span', { class: 'dot', style: `display:inline-block;vertical-align:-2px;margin-right:8px;background:${r.color}` }), r.name),
      el('td', {}, time),
      el('td', {}, s.bestLap !== null ? formatLapTime(s.bestLap) : '-'),
      el('td', {}, s.penalties ? `+${s.penalties}s` : ''),
    );
    table.append(tr);
  }
  const penalties = v.world.racers.flatMap((r) => r.penalties.map((p) => `${r.name}: +${p.seconds}s ${p.reason}`));
  show(
    el(
      'div',
      { class: 'screen overlay' },
      el(
        'div',
        { class: 'card wide' },
        el('h1', {}, 'Race results'),
        table,
        penalties.length ? el('h2', {}, 'Penalties') : null,
        penalties.length ? el('div', { class: 'muted' }, ...penalties.flatMap((p) => [p, el('br')])) : null,
        el(
          'div',
          { class: 'buttons' },
          v.isHost && v.onPlayAgain ? el('button', { class: 'primary', onclick: v.onPlayAgain }, 'Play again') : null,
          v.isHost && v.onContinue ? el('button', { onclick: v.onContinue }, 'Back to lobby') : null,
          v.onReplay ? el('button', { onclick: v.onReplay }, 'Watch last lap') : null,
          v.onMoment ? el('button', { onclick: v.onMoment }, 'Best moment') : null,
          !v.isHost ? el('span', { class: 'muted' }, 'Waiting for the host…') : null,
          el('button', { onclick: v.onLeave }, 'Leave'),
        ),
      ),
    ),
  );
}

/** Esc menu during a session. */
export function showPauseMenu(
  onResume: () => void,
  onLeave: () => void,
  note: string,
  leaveLabel = 'Leave',
  extra?: { label: string; onClick: () => void },
): void {
  show(
    el(
      'div',
      { class: 'screen overlay' },
      el(
        'div',
        { class: 'card' },
        el('h1', {}, 'Menu'),
        el('p', { class: 'sub' }, note),
        el(
          'div',
          { class: 'buttons' },
          el('button', { class: 'primary', onclick: onResume }, 'Resume'),
          extra ? el('button', { onclick: extra.onClick }, extra.label) : null,
          el('button', { onclick: onLeave }, leaveLabel),
        ),
        el('h2', {}, 'Settings'),
        settingsPanel(),
        el('details', {}, el('summary', {}, 'Controls'), controlsHelp()),
      ),
    ),
  );
}

export interface TyrePickerState {
  selected: Compound;
  ready: boolean;
  /** Seconds until the lights start at the latest. */
  endsIn: number;
  recommended: Compound;
  /** Extra advice, e.g. the two-compound rule. */
  note: string;
  /** Names of drivers not ready yet. */
  waitingFor: string[];
  /** Race length and whether tyres wear, for how long each set lasts. */
  laps: number;
  tyreWear: boolean;
}

/**
 * Starting tyre choice on the grid. Updates itself from `state()` until closed.
 * Returns a function that removes it.
 */
export function showTyrePicker(state: () => TyrePickerState, onPick: (c: Compound) => void, onReady: () => void): () => void {
  const cards = new Map<Compound, HTMLElement>();
  const lives = new Map<Compound, HTMLElement>();
  const grid = el('div', { class: 'tyres' });
  for (const c of ALL_COMPOUNDS) {
    const info = COMPOUNDS[c];
    const life = el('div', { class: 'muted' });
    lives.set(c, life);
    const bars = (label: string, value: number) =>
      el('div', { class: 'tyre-bar' }, el('span', {}, label), el('i', { style: `width:${Math.round(value * 100)}%` }));
    const card = el(
      'button',
      { class: 'tyre', onclick: () => onPick(c), title: `${info.name} (key ${ALL_COMPOUNDS.indexOf(c) + 1})` },
      el('div', { class: 'badge', style: `border-color:${info.color};color:${info.color}` }, info.letter),
      el('b', {}, info.name),
      bars('Dry', info.dryGrip / 1.025),
      bars('Wet', info.wetGrip / 1.025),
      life,
      el('div', { class: 'rec' }, 'Recommended'),
    );
    cards.set(c, card);
    grid.append(card);
  }
  const countdown = el('div', { class: 'muted' });
  const note = el('div', { class: 'muted' });
  const ready = el('button', { class: 'primary', onclick: onReady }, 'Ready (Enter)');
  show(
    el(
      'div',
      { class: 'screen overlay picker' },
      el('div', { class: 'card wide' }, el('h1', {}, 'Choose your starting tyres'), note, grid, el('div', { class: 'buttons' }, ready, countdown)),
    ),
  );
  const update = () => {
    const s = state();
    for (const [c, card] of cards) {
      card.classList.toggle('selected', c === s.selected);
      card.classList.toggle('recommended', c === s.recommended);
    }
    for (const [c, life] of lives) {
      const laps = tyreLife(c, s.laps, s.tyreWear);
      life.textContent = !s.tyreWear ? 'No tyre wear' : laps >= s.laps ? 'Lasts the race' : `Lasts ~${Math.round(laps)} laps`;
    }
    note.textContent = s.note;
    ready.disabled = s.ready;
    ready.textContent = s.ready ? 'Ready ✓' : 'Ready (Enter)';
    const waiting = s.waitingFor.length ? ` · waiting for ${s.waitingFor.join(', ')}` : '';
    countdown.textContent = `Lights in ${Math.max(0, Math.ceil(s.endsIn))} s at the latest${waiting}`;
  };
  update();
  const timer = setInterval(update, 100);
  return () => {
    clearInterval(timer);
    if (root.querySelector('.picker')) clearUi();
  };
}

export interface TimeTrialMenu {
  tracks: { id: string; name: string }[];
  track: string;
  /** The car (each class has its own leaderboard, ghosts and medals). */
  carClass: CarClassId;
  /** Picked another car: the menu is shown again for it. */
  onClass: (cls: CarClassId, track: string) => void;
  /** Full length (real size) circuits: their own leaderboards, ghosts and medals. */
  full: boolean;
  /** Switched between normal and full length: the menu is shown again for it. */
  onLength: (full: boolean, track: string) => void;
  board: Leaderboard;
  /** Signed in: medals are earned (and shown as won). */
  signedIn: boolean;
  /** Track id (not the board key), and whose ghost to race (see GhostChoice). */
  onDrive: (track: string, ghost: string) => void;
  onBack: () => void;
}

const drivenKey = () => `f1td.tt.driven.${playerId()}`;

/** Tracks this player has started a time trial on, in this browser. */
function drivenTracks(): Set<string> {
  try {
    const list = JSON.parse(localStorage.getItem(drivenKey()) ?? '[]') as unknown;
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Remember that a track was driven, so the menu stops calling it new. */
export function markTrackDriven(track: string): void {
  const all = drivenTracks();
  if (all.has(track)) return;
  all.add(track);
  try {
    localStorage.setItem(drivenKey(), JSON.stringify([...all]));
  } catch {
    // Only a hint in the menu.
  }
}

/** Open road: pick a landscape. A little painted card for each, from its colours. */
export function showOpenRoadMenu(maps: readonly OpenRoadMap[], carClass: CarClassId, onClass: (cls: CarClassId) => void, onDrive: (id: string) => void, onBack: () => void): void {
  const card = (m: OpenRoadMap) => {
    const [sky, far, near, road] = m.card;
    const art = `<svg viewBox="0 0 160 80" preserveAspectRatio="none" style="display:block;width:100%;height:72px;border-radius:8px 8px 0 0"><rect width="160" height="80" fill="${sky}"/><path d="M0 46 28 26 52 42 82 18 112 40 136 28 160 44V80H0Z" fill="${far}"/><path d="M0 52C40 44 110 60 160 50V80H0Z" fill="${near}"/><path d="M74 50h12L126 80H34Z" fill="${road}"/><path d="M80 53v5M80 62v7M80 73v7" stroke="#eee" stroke-width="1.2"/></svg>`;
    const pic = el('div', {});
    pic.innerHTML = art;
    return el(
      'button',
      { style: `padding:0;text-align:left;overflow:hidden;border-radius:9px;display:block;width:100%;${m.id === JOURNEY_ID ? 'grid-column:1/-1' : ''}`, onclick: () => onDrive(m.id) },
      pic,
      el('div', { style: 'padding:8px 10px 10px' }, el('b', { style: 'display:block;margin-bottom:2px' }, m.name), el('small', { class: 'muted', style: 'white-space:normal;display:block;line-height:1.3' }, m.blurb)),
    );
  };
  show(
    el(
      'div',
      { class: 'screen' },
      el(
        'div',
        { class: 'card wide' },
        el('h1', {}, 'Open road'),
        el('p', { class: 'sub' }, 'No track, no timer. A race car on a road that never ends. Pick your car and where to go.'),
        carChoices(carClass, (id) => id !== carClass && onClass(id)),
        el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px;margin:12px 0' }, ...maps.map(card)),
        el('div', { class: 'buttons' }, el('button', { onclick: onBack }, 'Back')),
      ),
    ),
  );
}

/** A car class, drawn top-down as in the game (nose to the right). */
function carIcon(cls: CarClassId): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const w = 132;
  const h = 56;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const p = CAR_CLASSES[cls].params;
  // Same scale for every car, so their sizes compare.
  const scale = (w * 0.8) / 6.6;
  ctx.scale(dpr, dpr);
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, scale);
  drawCar(ctx, p, 0.3, 0, 0, 0.15, '#e10600', { compound: 'soft', body: cls });
  return canvas;
}

/** The car cards: one per class, the chosen one marked. */
function carChoices(selected: CarClassId | null, onPick: (id: CarClassId) => void): HTMLElement {
  return el(
    'div',
    { class: 'car-picker' },
    ...CAR_CLASS_ORDER.map((id) =>
      el(
        'button',
        { class: `car-choice${id === selected ? ' selected' : ''}`, onclick: () => onPick(id) },
        carIcon(id),
        el('b', {}, CAR_CLASSES[id].name),
        el('small', { class: 'muted' }, CAR_CLASSES[id].blurb),
      ),
    ),
  );
}

/** Practice: pick a car and go. */
export function showPracticeMenu(selected: CarClassId, onDrive: (cls: CarClassId) => void, onBack: () => void): void {
  show(
    el(
      'div',
      { class: 'screen' },
      el(
        'div',
        { class: 'card wide' },
        el('h1', {}, 'Practice'),
        el('p', { class: 'sub' }, 'Alone on track, no pressure. Pick your car.'),
        carChoices(selected, onDrive),
        el('div', { class: 'buttons' }, el('button', { onclick: onBack }, 'Back')),
      ),
    ),
  );
}

/** Time trial: pick a track, see its leaderboard, drive. */
export function showTimeTrialMenu(m: TimeTrialMenu): void {
  // The track list: a stand-in for a <select> (`select.value`), which can't show badges.
  const select = { value: m.tracks.some((t) => t.id === m.track) ? m.track : (m.tracks[0]?.id ?? '') };
  /** Where this car's laps on a track are kept. */
  const key = (track: string) => boardKey(lengthKey(track, TRACKS[track], m.full), m.carClass);
  const cls = CAR_CLASSES[m.carClass];
  const carPicker = carChoices(m.carClass, (id) => id !== m.carClass && m.onClass(id, select.value));
  const driven = drivenTracks();
  const search = el('input', { type: 'text', placeholder: 'Search tracks', style: 'flex:1;min-width:0' });
  let filter: 'all' | 'new' | 'driven' = 'all';
  const chips = el('div', { class: 'chips', style: 'margin:0' });
  const list = el('div', { class: 'track-list' });
  const listNote = el('p', { class: 'muted', style: 'margin:6px 0 0' });
  const rowEls = new Map<string, HTMLButtonElement>();
  /** Tried before: a lap on the board (any device), or started here. */
  const triedOn = (id: string) => driven.has(key(id)) || bests[key(id)] !== undefined;
  const renderList = () => {
    const q = search.value.trim().toLowerCase();
    chips.replaceChildren(
      ...(
        [
          ['all', 'All'],
          ['new', 'Not driven'],
          ['driven', 'Driven'],
        ] as const
      ).map(([id, label]) => el('button', { class: `chip${filter === id ? ' active' : ''}`, onclick: () => ((filter = id), renderList()) }, label)),
    );
    rowEls.clear();
    list.replaceChildren();
    for (const t of m.tracks) {
      const tried = triedOn(t.id);
      if ((filter === 'new' && tried) || (filter === 'driven' && !tried) || (q && !t.name.toLowerCase().includes(q))) continue;
      const times = medalTimes(key(t.id));
      const best = bests[key(t.id)];
      const got = m.signedIn && times ? medalFor(best, times) : null;
      const row = el(
        'button',
        {
          class: `track-row${t.id === select.value ? ' selected' : ''}${tried ? '' : ' fresh'}`,
          onclick: () => {
            select.value = t.id;
            for (const [id, r] of rowEls) r.classList.toggle('selected', id === t.id);
            void load();
          },
        },
        el('span', { class: 'name' }, t.name),
        tried ? null : el('span', { class: 'new-tag' }, 'NEW'),
        el('span', { class: 'best' }, best !== undefined ? formatLapTime(best) : tried ? 'no lap yet' : ''),
        got ? el('span', { class: 'medal-chip', style: `--medal:${MEDAL_COLORS[got]}` }, MEDAL_NAMES[got]) : el('span', { class: 'medal-chip empty' }),
      );
      rowEls.set(t.id, row);
      list.append(row);
    }
    if (!list.childElementCount) list.append(el('p', { class: 'muted', style: 'padding:8px 10px;margin:0' }, filter === 'new' && !q ? "You've driven every track!" : 'No tracks match.'));
    const done = m.tracks.filter((t) => triedOn(t.id)).length;
    listNote.textContent = `Driven ${done} of ${m.tracks.length} tracks · ${m.tracks.length - done} new to you`;
  };
  search.addEventListener('input', renderList);
  const table = el('table', { class: 'results' });
  const status = el('p', { class: 'muted' });
  const ghost = el('select', { style: 'width:100%' });
  const medalBox = el('div', { class: 'medals' });
  const medalSummary = el('p', { class: 'muted' });
  const preview = el('div', { class: 'tt-preview' });
  const me = playerId();
  /** Our best time per track. */
  let bests: Record<string, number> = {};
  const showMedals = () => {
    const times = medalTimes(key(select.value));
    const best = bests[key(select.value)];
    const won = m.signedIn && times ? medalFor(best, times) : null;
    medalBox.replaceChildren(
      ...(times
        ? MEDALS.map((medal) => {
            const have = won !== null && MEDALS.indexOf(medal) >= MEDALS.indexOf(won);
            return el(
              'div',
              { class: `medal${have ? ' won' : ''}`, style: `--medal:${MEDAL_COLORS[medal]}` },
              el('i', {}),
              el('span', {}, MEDAL_NAMES[medal]),
              el('b', {}, formatLapTime(times[medal])),
            );
          })
        : []),
    );
    if (!m.signedIn) {
      medalSummary.textContent = 'Sign in (on the start screen) to earn medals. They are kept with your account.';
      return;
    }
    const counts = new Map<Medal, number>(MEDALS.map((x) => [x, 0]));
    for (const t of m.tracks) {
      const tt = medalTimes(key(t.id));
      const got = tt ? medalFor(bests[key(t.id)], tt) : null;
      if (got) counts.set(got, counts.get(got)! + 1);
    }
    const yours = best === undefined ? 'No lap here yet.' : `Your best here: ${formatLapTime(best)}.`;
    medalSummary.textContent = `${yours} Your ${cls.name} medals: ${MEDALS.map((x) => `${counts.get(x)} ${MEDAL_NAMES[x]}`).join(' · ')}`;
  };
  // Our times (guests too, to know which tracks we've driven); medals only count signed in.
  m.board
    .bestsOf(me, m.tracks.map((t) => key(t.id)))
    .then((b) => {
      bests = b;
      renderList();
      showMedals();
    })
    .catch((err) => console.warn(err));
  let shownFor = '';
  const load = async () => {
    const track = select.value;
    shownFor = track;
    preview.replaceChildren(
      el('div', { class: 'circuit-art enter' }, circuitSvg(track)),
      el('div', { class: 'circuit-title' }, el('span', { class: 'circuit-label' }, 'Selected circuit'), el('div', { class: 'circuit-name' }, TRACKS[track]?.name ?? track)),
    );
    showMedals();
    table.replaceChildren();
    status.textContent = 'Loading times…';
    const ghostOption = (value: string, text: string) => el('option', { value }, text);
    ghost.replaceChildren(ghostOption('auto', 'Record lap (yours once you hold the record)'), ghostOption('personal', 'Your best lap'), ghostOption('off', 'No ghost'));
    try {
      const rows = await m.board.top(key(track), 10);
      if (shownFor !== track) return;
      rows.forEach((r, i) => {
        if (r.player !== me) ghost.append(ghostOption(r.player, `P${i + 1} ${r.name} · ${formatLapTime(r.time)}`));
      });
      status.textContent = rows.length === 0 ? 'No times yet: set the first one!' : '';
      if (rows.length > 0) table.append(el('tr', {}, ...['Pos', 'Driver', 'Time', 'Gap'].map((h) => el('th', {}, h))));
      rows.forEach((r, i) =>
        table.append(
          el(
            'tr',
            { class: r.player === me ? 'me' : '' },
            el('td', {}, String(i + 1)),
            el('td', {}, r.name),
            el('td', {}, formatLapTime(r.time)),
            el('td', {}, i === 0 ? '' : `+${(r.time - rows[0].time).toFixed(3)}`),
          ),
        ),
      );
    } catch {
      if (shownFor === track) status.textContent = "Couldn't reach the leaderboard.";
    }
  };
  renderList();
  show(
    el(
      'div',
      { class: 'screen' },
      el(
        'div',
        { class: 'card wide' },
        el('h1', {}, 'Time Trial'),
        el(
          'p',
          { class: 'sub' },
          `Alone on track on soft tyres${cls.drs ? ', DRS in every zone and ERS' : ''}. All four wheels off the track and the lap is cancelled. ` +
            "Beat the times below and race the record holder's ghost. Every car has its own leaderboard.",
        ),
        el('h2', {}, 'Car'),
        carPicker,
        el('h2', {}, 'Track length'),
        el(
          'div',
          { class: 'chips', style: 'margin:0 0 6px' },
          el('button', { class: `chip${m.full ? '' : ' active'}`, onclick: () => m.full && m.onLength(false, select.value) }, 'Normal'),
          el('button', { class: `chip${m.full ? ' active' : ''}`, onclick: () => !m.full && m.onLength(true, select.value) }, 'Full length'),
        ),
        el(
          'p',
          { class: 'muted', style: 'margin:0 0 8px' },
          m.full
            ? 'Real size circuits: about twice as long, laps of 1-2 minutes, real straights and corners. Own leaderboard and medals.'
            : 'Compact circuits (about half size) for quick laps of 30-60 s.',
        ),
        el('div', { class: 'invite', style: 'align-items:center' }, search, chips),
        list,
        listNote,
        preview,
        el('h2', {}, 'Medals'),
        medalBox,
        medalSummary,
        el('h2', {}, 'Ghost to race'),
        ghost,
        el('p', { class: 'muted' }, 'Press G while driving to switch ghost.'),
        el('h2', {}, `${cls.name} ${m.board.global ? 'world leaderboard' : 'leaderboard (this device only)'}`),
        status,
        table,
        // Kept in view at the bottom of the card, so Drive is always one click away.
        el(
          'div',
          { class: 'buttons sticky' },
          el('button', { class: 'primary', onclick: () => m.onDrive(select.value, ghost.value) }, 'Drive'),
          el('button', { onclick: m.onBack }, 'Back'),
        ),
      ),
    ),
  );
  const picked = rowEls.get(select.value);
  if (picked) list.scrollTop = picked.offsetTop - list.clientHeight / 2;
  void load();
}
