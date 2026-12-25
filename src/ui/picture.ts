import wallUrl from './wall.webp';
import { PRACTICE_DAYS, type CardDay, type PracticeDay } from '../sessions';
import { STEMS, leafShapes, leafState, stemPath } from './branch';
import { fullDateOf, timeOf } from './dom';

/** The card as a picture, in its own pixels: 4 by 5, which chats and feeds show uncropped. */
export const PICTURE = { w: 1080, h: 1350 };
const PAPER = { x: 80, y: 80, w: 920, h: 1190 };
/** Where the note is written. The text field on screen sits exactly here. */
export const NOTE = { x: 152, y: 416, w: 776, h: 410 };
export const LEADING = 1.26;

const LATIN = '"Anek Latin Variable", "Anek Tamil Variable", sans-serif';
const TAMIL = '"Anek Tamil Variable", "Anek Latin Variable", sans-serif';
const COLOR = { ink: '#1d1a17', soft: '#5b5145', paper: '#fbf3e3', olive: '#4d5a34', cream: '#f1e7d3' };

/** Bodoni has no Tamil, and a slanted stand-in reads badly, so Tamil notes are set upright. */
export const noteFace = (text: string) =>
  /[\u0b80-\u0bff]/.test(text)
    ? { style: 'normal', weight: 500, family: TAMIL }
    : { style: 'italic', weight: 480, family: '"Bodoni Moda Variable", "Anek Tamil Variable", serif' };

const noteFont = (text: string, size: number) => {
  const { style, weight, family } = noteFace(text);
  return `${style} ${weight} ${size}px ${family}`;
};

type Ctx = CanvasRenderingContext2D;

function wrap(c: Ctx, text: string, width: number): string[] {
  const lines: string[] = [];
  const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const longer = line ? `${line} ${word}` : word;
      if (c.measureText(longer).width <= width) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      // One word wider than the card is broken between letters, never inside one.
      for (const { segment } of letters.segment(word)) {
        if (line && c.measureText(line + segment).width > width) {
          lines.push(line);
          line = '';
        }
        line += segment;
      }
    }
    lines.push(line);
  }
  return lines;
}

const ruler = document.createElement('canvas').getContext('2d')!;

/** A few words are set large; a longer note steps down until it fits. */
export function fitNote(text: string): { size: number; lines: string[] } {
  for (let size = 132; ; size -= 4) {
    ruler.font = noteFont(text, size);
    const lines = wrap(ruler, text, NOTE.w);
    if (lines.length * size * LEADING <= NOTE.h || size <= 36) return { size, lines };
  }
}

export const noteFontReady = (text: string) => document.fonts.load(noteFont(text, 60), text || 'a').catch(() => []);

let wall: Promise<HTMLImageElement> | null = null;
const loadWall = () => {
  wall ??= (async () => {
    const img = new Image();
    img.src = wallUrl;
    await img.decode();
    return img;
  })();
  wall.catch(() => (wall = null));
  return wall;
};

/** Everything the drawing needs, fetched once so sharing never waits on the network. */
export const pictureReady = () =>
  Promise.allSettled([
    loadWall(),
    document.fonts.load(`700 80px ${LATIN}`, 'Day 0123456789'),
    document.fonts.load(`650 40px ${TAMIL}`, 'வைகறை'),
    noteFontReady('a'),
  ]);

export interface CardContent extends CardDay {
  note: string;
  noted: (day: PracticeDay) => boolean;
  /** Still playing, so the day has a start but no end yet. */
  listening: boolean;
}

let blank: HTMLCanvasElement | null = null;

/** Wall, paper and band: the same on every card and the slowest part to draw, so it is drawn once. */
function blankCard(room: HTMLImageElement | null) {
  if (blank) return blank;
  const sheet = document.createElement('canvas');
  sheet.width = PICTURE.w;
  sheet.height = PICTURE.h;
  const c = sheet.getContext('2d')!;
  const { x, y, w, h } = PAPER;
  c.fillStyle = '#ead9bf';
  c.fillRect(0, 0, PICTURE.w, PICTURE.h);
  if (room) c.drawImage(room, 0, 0, PICTURE.w, PICTURE.h);

  // The paper stands a little off the wall: one close shadow, one long.
  for (const [blur, dx, dy, alpha] of [[70, -26, 44, 0.42], [14, -4, 8, 0.3]] as const) {
    c.save();
    c.shadowColor = `rgb(62 40 16 / ${alpha})`;
    c.shadowBlur = blur;
    c.shadowOffsetX = dx;
    c.shadowOffsetY = dy;
    c.fillStyle = COLOR.paper;
    c.beginPath();
    c.roundRect(x, y, w, h, 5);
    c.fill();
    c.restore();
  }
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h, 5);
  c.clip();

  c.fillStyle = COLOR.olive;
  c.fillRect(x, y, w, 88);
  const crease = c.createLinearGradient(0, y + 88, 0, y + 130);
  crease.addColorStop(0, 'rgb(90 60 20 / 0.2)');
  crease.addColorStop(0.16, 'rgb(255 255 255 / 0.4)');
  crease.addColorStop(1, 'rgb(255 255 255 / 0)');
  c.fillStyle = crease;
  c.fillRect(x, y + 88, w, 42);

  c.textBaseline = 'alphabetic';
  c.fillStyle = COLOR.cream;
  c.font = `650 36px ${LATIN}`;
  c.fillText('Vaikarai', NOTE.x, y + 57);
  c.font = `650 34px ${TAMIL}`;
  c.textAlign = 'right';
  c.fillText('வைகறை', NOTE.x + NOTE.w, y + 56);
  c.textAlign = 'left';
  c.restore();
  if (room) blank = sheet;
  return sheet;
}

/** With `writing`, the note's place is left clear for the text field on top. */
export async function drawCard(canvas: HTMLCanvasElement, card: CardContent, writing: boolean) {
  await Promise.all([pictureReady(), noteFontReady(card.note)]);
  const room = await loadWall().catch(() => null);
  canvas.width = PICTURE.w;
  canvas.height = PICTURE.h;
  const c = canvas.getContext('2d')!;
  const { x, y, w, h } = PAPER;

  c.drawImage(blankCard(room), 0, 0);
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h, 5);
  c.clip();
  c.textBaseline = 'alphabetic';

  c.fillStyle = COLOR.ink;
  c.font = `700 88px ${LATIN}`;
  c.fillText(`Day ${card.n} of ${PRACTICE_DAYS}`, NOTE.x - 4, 264);
  c.font = `420 34px ${LATIN}`;
  c.fillText(fullDateOf(card.day.startedAt), NOTE.x, 314);
  const { startedAt, endedAt } = card.day.sitting;
  c.fillText(`Started ${timeOf(startedAt)}${card.listening ? '' : `, ended ${timeOf(endedAt)}`}`, NOTE.x, 358);

  if (card.note && !writing) {
    const { size, lines } = fitNote(card.note);
    c.font = noteFont(card.note, size);
    c.fillStyle = COLOR.ink;
    // Browsers centre a line's letters in its leading; do the same so nothing moves on export.
    const m = c.measureText('a');
    const [up, down] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent];
    const first = NOTE.y + (size * LEADING - (up + down)) / 2 + up;
    lines.forEach((line, i) => c.fillText(line, NOTE.x, first + i * size * LEADING));
  }

  // Without a note the branch has the card to itself, so it moves up into the space.
  const bare = !card.note && !writing;
  const scale = NOTE.w / STEMS.wide.box[0];
  c.save();
  c.translate(NOTE.x, bare ? 610 : 838);
  c.scale(scale, scale);
  drawBranch(c, card);
  c.restore();

  c.fillStyle = COLOR.soft;
  c.font = `460 28px ${LATIN}`;
  c.fillText('Guided gratitude meditation in Tamil', NOTE.x, 1218);
  c.textAlign = 'right';
  c.fillText('vaikarai.vercel.app', NOTE.x + NOTE.w, 1218);
  c.textAlign = 'left';

  // The same window light and leaves that fall on the wall fall on the paper.
  if (room) {
    c.globalCompositeOperation = 'multiply';
    c.globalAlpha = 0.5;
    c.drawImage(room, 0, 0, PICTURE.w, PICTURE.h);
  }
  c.restore();
}

function drawBranch(c: Ctx, { grown, noted }: CardContent) {
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = '#6d5a3c';
  c.lineWidth = 2.4;
  c.stroke(new Path2D(stemPath('wide')));
  leafShapes('wide').forEach((leaf, i) => {
    const state = leafState(grown, i);
    const blade = new Path2D(leaf.blade);
    c.save();
    c.translate(leaf.x, leaf.y);
    c.rotate(leaf.angle);
    if (state === 'whole' || state === 'part') {
      c.fillStyle = state === 'whole' ? COLOR.olive : '#a9b086';
      c.strokeStyle = state === 'whole' ? '#3a4527' : '#5d6a40';
      c.lineWidth = 1.1;
      c.fill(blade);
      c.stroke(blade);
      c.strokeStyle = 'rgb(241 231 211 / 0.55)';
      c.lineWidth = 0.9;
      c.stroke(new Path2D(leaf.vein));
      if (noted(grown[i]!)) {
        const { cx, cy, rx, ry } = leaf.olive;
        c.beginPath();
        c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        c.fillStyle = '#6b3a52';
        c.fill();
        c.strokeStyle = '#47233a';
        c.lineWidth = 0.9;
        c.stroke();
      }
    } else {
      c.strokeStyle = 'rgb(77 90 52 / 0.6)';
      c.lineWidth = 1.1;
      c.stroke(blade);
    }
    c.restore();
  });
}

export async function cardFile(card: CardContent): Promise<File> {
  const canvas = document.createElement('canvas');
  await drawCard(canvas, card, false);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.93));
  if (!blob) throw new Error('The picture could not be made.');
  return new File([blob], `vaikarai-day-${card.n}.jpg`, { type: 'image/jpeg' });
}
