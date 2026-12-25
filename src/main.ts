import '@fontsource-variable/anek-latin/index.css';
import '@fontsource-variable/anek-tamil/index.css';
import '@fontsource-variable/bodoni-moda/wght-italic.css';
import './style.css';
import { Player, type Status } from './player';
import { PRACTICE_DAYS, dayKey, heard, offerFor, resumePosition, store, summarise, withNote } from './sessions';
import { RECORD, angleDelta, secondsFromTurn } from './record';
import { clunk } from './ui/clunk';
import { renderCard } from './ui/card';
import { renderLog } from './ui/log';
import type { Layout, Rect, Stage } from './scene/stage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const root = document.documentElement;
const plate = $<HTMLButtonElement>('play');
const record = $('record');
const line = $('line');
const under = $('under');
const offer = $<HTMLButtonElement>('offer');
const toggle = $<HTMLButtonElement>('toggle');
const seek = $<HTMLInputElement>('seek');
const replay = $<HTMLButtonElement>('replay');
const openLog = $<HTMLButtonElement>('open-log');
const dayCount = $('day-count');
const logCard = $<HTMLDialogElement>('log');
const themeColor = document.querySelector('meta[name="theme-color"]');

const player = new Player();
let log = store.read();
let stage: Stage | null = null;
const byFinger = matchMedia('(pointer: coarse)').matches;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ── Where we left off ─────────────────────────────────────────────
const resumeAt = resumePosition(log, player.duration, Date.now());
if (resumeAt) player.seek(resumeAt);

// ── Words on the ledge ────────────────────────────────────────────
const countedToday = () => summarise(log).roundDays.at(-1)?.key === dayKey(Date.now());

/** The bar already says where the record is, so words only appear when they add something. */
function caption(status: Status): [string, string] {
  switch (status) {
    case 'loading':
      return ['Winding up', ''];
    case 'playing':
    case 'paused':
      return ['', ''];
    case 'ended':
      // Someone who wound straight to the end has not had their day yet.
      return ['The sun is up.', countedToday() ? `That was day ${summarise(log).roundDays.length} of ${PRACTICE_DAYS}.` : ''];
    case 'error':
      return ['The record did not load.', 'Check your connection, then press play again.'];
    default:
      return player.time > 1
        ? [`You stopped at ${clock(player.time)} today.`, 'Press play to carry on.']
        : ['27 minutes of gratitude, guided in Tamil.', 'Best before sunrise, 4:30 to 6:00, for 48 days.'];
  }
}

const write = (node: HTMLElement, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

function showOffer() {
  const what = offerFor(summarise(log).days, player.status, byFinger, Date.now());
  if (what) write(offer, what === 'share' ? 'Share card' : 'View my previous session');
  offer.hidden = !what;
  if (what) root.dataset.offer = what;
  else delete root.dataset.offer;
}

let previous: Status | null = null;
player.subscribe((p) => {
  const [main, sub] = caption(p.status);
  write(line, main);
  write(under, sub);
  showOffer();

  const fresh = p.time < 1 && !p.running;
  const goOn = p.time > 1 && p.status !== 'ended';
  root.dataset.record = p.status;
  plate.setAttribute('aria-pressed', String(p.running));
  plate.setAttribute('aria-label', p.running ? 'Pause' : goOn ? 'Carry on' : 'Play now');
  toggle.setAttribute('aria-label', p.running ? 'Pause' : 'Play');
  replay.disabled = fresh;
  write($('now'), clock(p.time));
  write($('length'), clock(p.duration));
  seek.max = String(Math.round(p.duration));
  seek.value = String(Math.round(p.time));
  seek.style.setProperty('--played', `${p.progress * 100}%`);
  seek.setAttribute('aria-valuetext', `${clock(p.time)} of ${clock(p.duration)}`);
  stage?.setDay(dayFor(p));
  if (previous !== p.status) {
    if (previous === 'playing' || p.status === 'ended') save();
    previous = p.status;
  }
});

/** The room rests in morning light, drops to night when the record starts, and rises with it. */
function dayFor(p: Player): number {
  if (p.status === 'ended' || (p.status === 'idle' && p.time < 1) || (p.status === 'error' && p.time < 1)) return 1;
  return p.progress;
}

// ── Practice log ──────────────────────────────────────────────────
let unsaved = 0;
player.onHeard = (seconds) => {
  log = heard(log, seconds, player.duration, Date.now());
  unsaved += seconds;
  if (unsaved > 5) save();
};

function save() {
  unsaved = 0;
  log = { ...log, position: player.status === 'ended' ? 0 : player.time, positionAt: Date.now() };
  store.write(log);
  showCount();
}

function showCount() {
  const { roundDays } = summarise(log);
  const today = roundDays.at(-1)?.key === dayKey(Date.now());
  write(dayCount, roundDays.length ? String(roundDays.length) : '');
  openLog.classList.toggle('today', today);
  openLog.setAttribute('aria-label', roundDays.length ? `Your sessions, day ${roundDays.length} of ${PRACTICE_DAYS}` : 'Your sessions');
}
showCount();
store.watch(() => {
  // Another tab moved the log on. Take its sessions unless this tab is the one listening.
  if (!player.running) log = store.read();
  showCount();
  showOffer();
});
addEventListener('pagehide', () => player.time > 1 && previous !== 'idle' && save());
document.addEventListener('visibilitychange', () => document.hidden && player.running && save());

// ── Sessions, and the card for each day ───────────────────────────
const noteFor = (key: string) => log.notes[key] ?? '';
/** A phone has better things to do than sway leaves behind an open card. */
const quieten = () => byFinger && stage?.rest(logCard.open);
logCard.addEventListener('close', quieten);

function openSessions() {
  const title = renderLog(logCard, { summary: summarise(log), noteFor, onOpen: openCard });
  if (!logCard.open) logCard.showModal();
  title.focus({ preventScroll: true }); // Safari would otherwise ring the first thing it finds.
  quieten();
}
function openCard(key: string) {
  if (!logCard.open) logCard.showModal();
  quieten();
  renderCard(logCard, {
    days: summarise(log).days,
    key,
    noteFor,
    keepNote: (day, note) => {
      log = withNote(log, day, note);
      return store.write(log);
    },
    onBack: openSessions,
    playing: () => player.running,
  });
}
openLog.addEventListener('click', openSessions);
// Once today counts it is the last day in the log, so both offers open the latest card.
offer.addEventListener('click', () => openCard(summarise(log).days.at(-1)!.key));
logCard.addEventListener('click', (e) => e.target === logCard && logCard.close());

// ── The plate ───────────────────────────────────────────────────────
plate.addEventListener('pointerenter', () => player.warm(), { once: true });
plate.addEventListener('focus', () => player.warm(), { once: true });
plate.addEventListener('pointerdown', () => stage?.hold(true));
for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
  plate.addEventListener(type, () => stage?.hold(false));
}
plate.addEventListener('click', () => {
  clunk(!player.running);
  player.toggle();
});
toggle.addEventListener('click', () => plate.click());
replay.addEventListener('click', () => {
  if (!player.running) clunk(true);
  player.replay();
});
seek.addEventListener('input', () => {
  const from = player.time;
  player.hold(Number(seek.value));
  stage?.turn(((player.time - from) / RECORD.secondsPerTurn) * Math.PI * 2);
});
// Browsers skip 'change' when a drag ends where it began, so the finger lifting counts too.
for (const type of ['change', 'pointerup', 'pointercancel', 'blur'] as const) {
  seek.addEventListener(type, () => {
    if (player.letGo() && !player.running) save();
  });
}
addEventListener('keydown', (e) => {
  if (logCard.open || e.metaKey || e.ctrlKey || e.altKey) return;
  const onButton = e.target instanceof HTMLButtonElement;
  if (e.key === ' ' && !onButton && !e.repeat) {
    e.preventDefault();
    plate.click();
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    windBy(e.key === 'ArrowRight' ? 15 : -15);
  } else if (e.target === seek && (e.key === 'Home' || e.key === 'End')) {
    e.preventDefault();
    windBy(e.key === 'Home' ? -player.time : player.duration - player.time - 1);
  }
});

function windBy(seconds: number) {
  const from = player.time;
  player.seek(from + seconds);
  stage?.turn(((player.time - from) / RECORD.secondsPerTurn) * Math.PI * 2);
  if (player.status === 'idle' || player.status === 'paused') save();
}

// ── Turning by hand ───────────────────────────────────────────────
// The record is seen at an angle, so the drag is measured on the record, not on the glass.
let grip: { angle: number; to: number } | null = null;
const clockwise = (e: PointerEvent) => {
  const box = record.getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width - 0.5;
  const y = (e.clientY - box.top) / box.height - 0.5;
  return Math.atan2(y, x);
};
record.addEventListener('pointerdown', (e) => {
  grip = { angle: clockwise(e), to: player.time };
  record.setPointerCapture(e.pointerId);
  record.classList.add('held');
});
record.addEventListener('pointermove', (e) => {
  if (!grip) return;
  const angle = clockwise(e);
  const turn = angleDelta(grip.angle, angle);
  grip.angle = angle;
  grip.to = Math.min(player.duration - 1, Math.max(0, grip.to + secondsFromTurn(turn)));
  player.hold(grip.to);
  stage?.turn(turn);
});
const release = () => {
  if (!grip) return;
  grip = null;
  player.letGo();
  record.classList.remove('held');
  save();
};
record.addEventListener('pointerup', release);
record.addEventListener('pointercancel', release);

// ── The room ──────────────────────────────────────────────────────
const place = (node: HTMLElement, r: Rect) => {
  node.style.left = `${r.x}px`;
  node.style.top = `${r.y}px`;
  node.style.width = `${r.w}px`;
  node.style.height = `${r.h}px`;
};
const onLayout = ({ plate: p, record: r, whole }: Layout) => {
  // The plate can be drawn small on a sideways phone; its touch area never is.
  const padX = Math.max(0, (48 - p.w) / 2);
  const padY = Math.max(0, (48 - p.h) / 2);
  place(plate, { x: p.x - padX, y: p.y - padY, w: p.w + padX * 2, h: p.h + padY * 2 });
  place(record, r);
  root.style.setProperty('--ledge', `${whole.y + whole.h}px`);
  root.style.setProperty('--left', `${whole.x}px`);
};

addEventListener('pointermove', (e) => stage?.point(e.clientX, e.clientY), { passive: true });
addEventListener('pointerdown', (e) => stage?.point(e.clientX, e.clientY), { passive: true });

/** Without WebGL, or if the phone takes it away mid-session, the still picture stays and the record still plays. */
function goFlat() {
  root.dataset.view = 'flat';
  for (const node of [plate, record]) node.removeAttribute('style');
  root.dataset.room = 'day';
  for (const name of ['--ledge', '--top', '--bottom']) root.style.removeProperty(name);
}

async function mount() {
  const canvas = $<HTMLCanvasElement>('stage');
  try {
    const { Stage } = await import('./scene/stage');
    // A finger, not a cursor, means a phone or tablet: draw the light way.
    const next = await Stage.create(canvas, byFinger);
    next.pulse = () => ({ progress: player.progress, running: player.running, level: player.level() });
    next.onLayout = onLayout;
    next.onRoom = (night) => {
      root.dataset.room = night ? 'night' : 'day';
    };
    next.onEdges = (top, bottom) => {
      root.style.setProperty('--top', top);
      root.style.setProperty('--bottom', bottom);
      themeColor?.setAttribute('content', top);
    };
    // The still shows full morning, so the room starts there and moves to wherever the record is.
    next.setDay(dayFor(player));
    stage = next;
    quieten();
    void player.loadLevels().then((levels) => levels && next.press(levels));
    next.onReady = () => {
      root.dataset.view = 'live';
      // Get the first minutes of sound ready while they settle, unless they are saving data.
      const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
      if (!connection?.saveData) player.warm();
    };
    next.start();
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        stage = null;
        next.dispose();
        goFlat();
        const fresh = canvas.cloneNode() as HTMLCanvasElement;
        canvas.replaceWith(fresh);
        const retry = () => {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', retry);
          setTimeout(() => void mount(), 400);
        };
        document.addEventListener('visibilitychange', retry);
        retry();
      },
      { once: true },
    );
  } catch (err) {
    console.warn('Falling back to a still of the gramophone.', err);
    goFlat();
  }
}
void mount();
if (new URLSearchParams(location.search).has('speed')) void import('./ui/speed').then(({ showSpeed }) => showSpeed(() => stage));

if (import.meta.env.DEV) Object.assign(window, { player, stage: () => stage });
