import { PRACTICE_DAYS, type PracticeDay, type Session, type Summary } from '../sessions';

const NS = 'http://www.w3.org/2000/svg';
type Point = [number, number];

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export function spokenLength(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const dateOf = (ms: number) =>
  new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const timeOf = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();

/** Two shapes for the same 48 leaves: a long reach for wide cards, a climbing one for narrow. */
const STEMS = {
  wide: { box: [680, 260], curve: [[10, 226], [210, 262], [420, 40], [664, 52]] },
  tall: { box: [360, 290], curve: [[30, 276], [250, 262], [70, 60], [330, 34]] },
} satisfies Record<string, { box: Point; curve: Point[] }>;

function bezier([a, b, c, d]: Point[], t: number): { at: Point; angle: number } {
  const u = 1 - t;
  const mix = (i: 0 | 1) =>
    u ** 3 * a![i] + 3 * u * u * t * b![i] + 3 * u * t * t * c![i] + t ** 3 * d![i];
  const slope = (i: 0 | 1) =>
    3 * u * u * (b![i] - a![i]) + 6 * u * t * (c![i] - b![i]) + 3 * t * t * (d![i] - c![i]);
  return { at: [mix(0), mix(1)], angle: Math.atan2(slope(1), slope(0)) };
}

/** Even spacing along the curve, which a raw bezier parameter does not give. */
function evenly(curve: Point[], count: number) {
  const steps = 400;
  const lengths = [0];
  let prev = bezier(curve, 0).at;
  for (let i = 1; i <= steps; i++) {
    const p = bezier(curve, i / steps).at;
    lengths.push(lengths[i - 1]! + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
    prev = p;
  }
  const total = lengths[steps]!;
  return Array.from({ length: count }, (_, i) => {
    const want = total * (0.05 + (0.95 * i) / (count - 1));
    const at = lengths.findIndex((l) => l >= want - 1e-6);
    return bezier(curve, at / steps);
  });
}

function branch(kind: keyof typeof STEMS, days: PracticeDay[], onPick: (day: PracticeDay | null, n: number) => void) {
  const { box, curve } = STEMS[kind];
  const root = svg('svg', {
    viewBox: `0 0 ${box[0]} ${box[1]}`,
    class: `branch ${kind}`,
    role: 'img',
    'aria-label': `An olive branch with ${PRACTICE_DAYS} leaves, ${days.length} of them grown`,
  });
  const [a, b, c, d] = curve as [Point, Point, Point, Point];
  root.append(svg('path', { class: 'stem', d: `M${a}C${b} ${c} ${d}` }));

  const nodes = evenly(curve as Point[], PRACTICE_DAYS / 2);
  for (let i = 0; i < PRACTICE_DAYS; i++) {
    const node = nodes[Math.floor(i / 2)]!;
    const side = i % 2 ? 1 : -1;
    const along = i / PRACTICE_DAYS;
    const wobble = Math.sin(i * 12.9898) * 0.5;
    const length = (kind === 'wide' ? 58 : 47) * (1 - along * 0.34) * (1 + wobble * 0.18);
    const width = length * 0.155;
    const tip = i === PRACTICE_DAYS - 1;
    const angle = node.angle + (tip ? 0.12 : side * (0.86 - along * 0.2 + wobble * 0.16));
    const day = days[i];
    const leaf = svg('g', {
      class: day ? (day.whole ? 'leaf whole' : 'leaf part') : i === days.length ? 'leaf next' : 'leaf',
      transform: `translate(${node.at[0].toFixed(1)} ${node.at[1].toFixed(1)}) rotate(${((angle * 180) / Math.PI).toFixed(1)})`,
    });
    const l = length;
    const w = width;
    leaf.append(
      svg('path', {
        class: 'blade',
        d: `M3 0C${l * 0.24} ${-w * 1.25} ${l * 0.68} ${-w * 1.1} ${l} 0C${l * 0.68} ${w * 1.1} ${l * 0.24} ${w * 1.25} 3 0Z`,
      }),
      svg('path', { class: 'vein', d: `M3 0H${l * 0.86}` }),
    );
    if (day) {
      leaf.style.setProperty('--i', String(i));
      leaf.addEventListener('pointerenter', () => onPick(day, i + 1));
      leaf.addEventListener('pointerleave', () => onPick(null, 0));
    }
    root.append(leaf);
  }
  return root;
}

function row(s: Session) {
  const li = el('li');
  li.append(
    el('span', 'date', dateOf(s.startedAt)),
    el('span', 'time', timeOf(s.startedAt)),
    el('span', 'length', s.whole ? 'Whole record' : spokenLength(s.listened)),
  );
  return li;
}

/** Fills the inlay card. It is rebuilt on each opening, so it never shows a stale day. */
export function renderLog(dialog: HTMLDialogElement, summary: Summary) {
  const { roundDays, days, round, totalSeconds, recent } = summary;
  const card = el('div', 'card');

  const spine = el('div', 'spine');
  spine.setAttribute('aria-hidden', 'true');
  const name = el('span', '', 'Vaikarai');
  const tamil = el('span', '', 'வைகறை');
  tamil.lang = 'ta';
  spine.append(name, tamil);

  const front = el('div', 'front');
  const title = el('h2', '', days.length ? `Day ${roundDays.length} of ${PRACTICE_DAYS}` : `${PRACTICE_DAYS} days`);
  title.id = 'log-title';
  const total = days.length
    ? `${days.length} ${days.length === 1 ? 'day' : 'days'}, ${spokenLength(totalSeconds)} listened${round > 1 ? `. Branch ${round}.` : ''}`
    : 'Each day you listen, a leaf turns green.';
  const readout = el('p', 'readout', total);
  const pick = (day: PracticeDay | null, n: number) => {
    readout.textContent = day ? `Day ${n}: ${dateOf(day.startedAt)}, ${timeOf(day.startedAt)}, ${spokenLength(day.listened)}` : total;
  };
  const head = el('header');
  head.append(title, readout);
  front.append(head, branch('wide', roundDays, pick), branch('tall', roundDays, pick));

  const back = el('div', 'back');
  if (recent.length) {
    const list = el('ol');
    list.setAttribute('aria-label', 'Recent sessions');
    list.append(...recent.slice(0, 6).map(row));
    back.append(list);
  } else {
    back.append(el('p', 'empty', 'Press play to begin the first one. A minute is enough to count.'));
  }
  back.append(el('p', 'note', 'Kept in this browser only.'));

  const close = el('button', 'close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close sessions');
  close.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  close.addEventListener('click', () => dialog.close());

  card.append(spine, front, back, close);
  dialog.replaceChildren(card);
}
