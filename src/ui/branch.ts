import { PRACTICE_DAYS, type PracticeDay } from '../sessions';
import { svg } from './dom';

type Point = [number, number];

/** Two shapes for the same 48 leaves: a long reach for wide cards, a climbing one for narrow. */
export const STEMS = {
  wide: { box: [680, 260], curve: [[10, 226], [210, 262], [420, 40], [664, 52]] },
  tall: { box: [360, 290], curve: [[30, 276], [250, 262], [70, 60], [330, 34]] },
} satisfies Record<string, { box: Point; curve: Point[] }>;
export type Kind = keyof typeof STEMS;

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

export interface LeafShape {
  x: number;
  y: number;
  /** Radians, pointing from the stem to the tip. */
  angle: number;
  blade: string;
  vein: string;
  /** Where an olive hangs, for days with a note. */
  olive: { cx: number; cy: number; rx: number; ry: number };
}

export const stemPath = (kind: Kind) => {
  const [a, b, c, d] = STEMS[kind].curve;
  return `M${a}C${b} ${c} ${d}`;
};

/** The same leaves for the page and for the picture people share. */
export function leafShapes(kind: Kind): LeafShape[] {
  const nodes = evenly(STEMS[kind].curve as Point[], PRACTICE_DAYS / 2);
  return Array.from({ length: PRACTICE_DAYS }, (_, i) => {
    const node = nodes[Math.floor(i / 2)]!;
    const side = i % 2 ? 1 : -1;
    const along = i / PRACTICE_DAYS;
    const wobble = Math.sin(i * 12.9898) * 0.5;
    const l = (kind === 'wide' ? 58 : 47) * (1 - along * 0.34) * (1 + wobble * 0.18);
    const w = l * 0.155;
    const tip = i === PRACTICE_DAYS - 1;
    return {
      x: node.at[0],
      y: node.at[1],
      angle: node.angle + (tip ? 0.12 : side * (0.86 - along * 0.2 + wobble * 0.16)),
      blade: `M3 0C${l * 0.24} ${-w * 1.25} ${l * 0.68} ${-w * 1.1} ${l} 0C${l * 0.68} ${w * 1.1} ${l * 0.24} ${w * 1.25} 3 0Z`,
      vein: `M3 0H${l * 0.86}`,
      olive: { cx: l * 0.3, cy: side * l * 0.2, rx: l * 0.135, ry: l * 0.105 },
    };
  });
}

export const leafState = (days: PracticeDay[], i: number) => {
  const day = days[i];
  return day ? (day.whole ? 'whole' : 'part') : i === days.length ? 'next' : '';
};

export interface Picking {
  noted: (day: PracticeDay) => boolean;
  /** The pointer is resting on a day, or has left. */
  rest: (day: PracticeDay | null, n: number) => void;
  open: (day: PracticeDay) => void;
}

export function branch(kind: Kind, days: PracticeDay[], pick: Picking) {
  const { box } = STEMS[kind];
  const root = svg('svg', {
    viewBox: `0 0 ${box[0]} ${box[1]}`,
    class: `branch ${kind}`,
    role: 'img',
    'aria-label': `An olive branch with ${PRACTICE_DAYS} leaves, ${days.length} of them grown`,
  });
  root.append(svg('path', { class: 'stem', d: stemPath(kind) }));
  leafShapes(kind).forEach((shape, i) => {
    const day = days[i];
    const leaf = svg('g', {
      class: `leaf ${leafState(days, i)}`.trim(),
      transform: `translate(${shape.x.toFixed(1)} ${shape.y.toFixed(1)}) rotate(${((shape.angle * 180) / Math.PI).toFixed(1)})`,
    });
    leaf.append(svg('path', { class: 'blade', d: shape.blade }), svg('path', { class: 'vein', d: shape.vein }));
    if (day) {
      if (pick.noted(day)) leaf.append(svg('ellipse', { class: 'olive', ...shape.olive }));
      leaf.style.setProperty('--i', String(i));
      leaf.addEventListener('pointerenter', () => pick.rest(day, i + 1));
      leaf.addEventListener('pointerleave', () => pick.rest(null, 0));
      leaf.addEventListener('click', () => pick.open(day));
    }
    root.append(leaf);
  });
  return root;
}
