import { CanvasTexture, NoColorSpace, SRGBColorSpace } from 'three';

const LATIN = '"Anek Latin Variable"';
const TAMIL = '"Anek Tamil Variable"';
const SERIF = '"Bodoni Moda Variable"';
const CREAM = '#f1e7d3';

export async function loadFaces() {
  const faces = Promise.all([
    document.fonts.load(`700 40px ${LATIN}`, 'GUIDED'),
    document.fonts.load(`600 40px ${TAMIL}`, 'வைகறை தமிழ்'),
    document.fonts.load(`italic 500 40px ${SERIF}`, 'GRATITUDE'),
  ]);
  // Slow fonts must not hold the page back; the printing is redone when they land.
  const late = new Promise<false>((ok) => setTimeout(() => ok(false), 2500));
  return { ready: await Promise.race([faces.then(() => true), late]), faces };
}

type Draw = (c: CanvasRenderingContext2D) => void;

function print(widthCm: number, heightCm: number, perCm: number, draw: Draw, colour = true) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthCm * perCm);
  canvas.height = Math.round(heightCm * perCm);
  const c = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.anisotropy = 8;
  const redraw = () => {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.scale(perCm, perCm);
    draw(c);
    texture.needsUpdate = true;
  };
  redraw();
  return { texture, redraw };
}

const spaced = (c: CanvasRenderingContext2D, em: number, size: number) => {
  if ('letterSpacing' in c) c.letterSpacing = `${em * size}px`;
};

/** The paper at the centre of the record, set after the cover. */
export const recordLabel = (r: number) =>
  print(r * 2, r * 2, 260, (c) => {
    c.translate(r, r);
    c.fillStyle = '#4c5232';
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#d6b26e';
    c.lineWidth = 0.035;
    c.beginPath();
    c.arc(0, 0, r - 0.12, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = CREAM;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.font = `700 0.42px ${LATIN}`;
    spaced(c, 0.04, 0.42);
    c.fillText('GUIDED', 0, -0.86);
    c.font = `italic 500 0.5px ${SERIF}`;
    spaced(c, 0.01, 0.5);
    c.fillText('GRATITUDE', 0, -0.36);
    c.font = `700 0.4px ${LATIN}`;
    spaced(c, 0.03, 0.4);
    c.fillText('MEDITATION', 0, 0.66);
    c.font = `600 0.4px ${TAMIL}`;
    spaced(c, 0, 0.4);
    c.fillText('தமிழ்', 0, 1.18);
  });

/** Gold lettering above the plate. White is gold, black is bare wood. */
export const nameLeaf = (w: number, h: number) =>
  print(
    w,
    h,
    200,
    (c) => {
      c.fillStyle = '#000';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff';
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.font = `650 ${h * 0.68}px ${TAMIL}`;
      c.fillText('வைகறை', w / 2, h * 0.7);
    },
    false,
  );

/** The plate says what pressing it will do. */
export const plateFace = (w: number, h: number, playing: boolean) =>
  print(w, h, 200, (c) => {
    const dark = 'rgba(40,22,6,.93)';
    c.strokeStyle = 'rgba(40,22,6,.6)';
    c.lineWidth = 0.045;
    c.beginPath();
    c.roundRect(0.16, 0.16, w - 0.32, h - 0.32, 0.12);
    c.stroke();
    c.fillStyle = c.strokeStyle = dark;
    c.lineJoin = 'round';
    c.lineWidth = 0.1;
    const size = h * 0.52;
    c.font = `640 ${size}px ${LATIN}`;
    c.textBaseline = 'alphabetic';
    const words = playing ? 'Pause' : 'Play now';
    const text = c.measureText(words).width;
    const mark = size * 0.62;
    const gap = size * 0.34;
    const x = (w - mark - gap - text) / 2;
    const mid = h / 2;
    c.beginPath();
    if (playing) {
      for (const at of [0.06, 0.6]) c.rect(x + mark * at, mid - mark * 0.52, mark * 0.24, mark * 1.04);
    } else {
      c.moveTo(x, mid - mark * 0.58);
      c.lineTo(x + mark, mid);
      c.lineTo(x, mid + mark * 0.58);
      c.closePath();
    }
    c.fill();
    c.stroke();
    c.fillText(words, x + mark + gap, mid + size * 0.31);
  });

/* ── Reliefs ──────────────────────────────────────────────────────
   Height drawings: brighter stands prouder. The ornament is the olive
   branch from the cover and the dot grid of a kolam. */

function leaf(c: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number, width = 0.3) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(length * 0.25, -length * width, length * 0.7, -length * width * 0.9, length, 0);
  c.bezierCurveTo(length * 0.7, length * width * 0.9, length * 0.25, length * width, 0, 0);
  c.fill();
  c.globalCompositeOperation = 'multiply';
  c.strokeStyle = '#8a8a8a';
  c.lineWidth = length * 0.05;
  c.beginPath();
  c.moveTo(length * 0.08, 0);
  c.lineTo(length * 0.86, 0);
  c.stroke();
  c.restore();
}

function sprig(
  c: CanvasRenderingContext2D,
  x: number, y: number, heading: number, curl: number, length: number, pairs: number, size: number,
) {
  const step = length / pairs;
  let a = heading;
  c.lineCap = 'round';
  c.lineWidth = size * 0.13;
  for (let i = 0; i <= pairs; i++) {
    const nx = x + Math.cos(a) * step;
    const ny = y + Math.sin(a) * step;
    const s = size * (1 - (i / pairs) * 0.4);
    if (i < pairs) {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(nx, ny);
      c.stroke();
    }
    if (i > 0) for (const side of [-1, 1]) leaf(c, x, y, a + side * 0.85, s);
    if (i === pairs) leaf(c, x, y, a, s);
    x = nx;
    y = ny;
    a += curl / pairs;
  }
}

function flower(c: CanvasRenderingContext2D, x: number, y: number, r: number, petals = 8) {
  for (let i = 0; i < petals; i++) leaf(c, x, y, (i / petals) * Math.PI * 2 + 0.2, r, 0.36);
  c.beginPath();
  c.arc(x, y, r * 0.24, 0, Math.PI * 2);
  c.fill();
}

const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
};

/** One panel of the horn, throat at the bottom, rim at the top. */
export const petalRelief = () =>
  print(
    1,
    2,
    512,
    (c) => {
      c.fillStyle = '#5c5c5c';
      c.fillRect(0, 0, 1, 2);
      c.fillStyle = c.strokeStyle = '#e4e4e4';
      // Beaded borders beside each rib
      for (let y = 0.05; y < 1.72; y += 0.042) {
        dot(c, 0.085, y, 0.0125);
        dot(c, 0.915, y, 0.0125);
        if (y < 1.15) {
          dot(c, 0.135, y + 0.02, 0.0095);
          dot(c, 0.865, y + 0.02, 0.0095);
        }
      }
      for (let x = 0.13; x < 0.9; x += 0.045) dot(c, x, 0.06, 0.0125);
      sprig(c, 0.5, 1.8, -Math.PI / 2, 0.15, 0.95, 7, 0.2);
      flower(c, 0.5, 0.46, 0.23, 10);
      sprig(c, 0.5, 1.05, -2.5, 1.0, 0.42, 4, 0.11);
      sprig(c, 0.5, 1.05, -0.64, -1.0, 0.42, 4, 0.11);
      // Kolam dots fill the ground
      for (let row = 0; row < 26; row++) {
        for (let col = 0; col < 14; col++) {
          const x = 0.2 + col * 0.05 + (row % 2) * 0.025;
          const y = 0.13 + row * 0.044;
          if (x > 0.82) continue;
          const nearFlower = Math.hypot(x - 0.5, y - 0.46) < 0.25;
          const nearStem = Math.abs(x - 0.5) < 0.21 && y > 0.78;
          if (!nearFlower && !nearStem && y < 1.0) dot(c, x, y, 0.0085);
        }
      }
    },
    false,
  );

export const CARVING = { w: 9.5, h: 3.9 } as const;

/** The fretwork on the cabinet's sides. `clear` leaves a smooth field for the plate. */
export const carvingRelief = (clear: boolean) =>
  print(
    CARVING.w,
    CARVING.h,
    110,
    (c) => {
      const { w, h } = CARVING;
      c.fillStyle = '#1c1c1c';
      c.fillRect(0, 0, w, h);
      c.fillStyle = c.strokeStyle = '#e8e8e8';
      for (const m of [1, -1]) {
        c.save();
        c.translate(w / 2, 0);
        c.scale(m, 1);
        sprig(c, 0.1, h - 0.25, -0.35, -0.9, 4.3, 9, 0.86);
        sprig(c, 1.6, h - 0.2, -0.1, -0.7, 2.9, 7, 0.62);
        sprig(c, 0.3, 1.9, -0.8, 1.3, 2.7, 7, 0.68);
        sprig(c, 2.7, 1.55, -0.9, 1.5, 1.9, 5, 0.56);
        flower(c, 3.95, 2.35, 0.62);
        flower(c, 2.75, 0.72, 0.46);
        flower(c, 4.2, 0.62, 0.4);
        c.restore();
      }
      if (clear) {
        c.fillStyle = '#e8e8e8';
        c.beginPath();
        c.roundRect(w / 2 - 3.05, 0.02, 6.1, h - 0.04, 0.3);
        c.fill();
      } else {
        flower(c, w / 2, 1.5, 0.95, 12);
      }
      c.strokeStyle = '#e8e8e8';
      c.lineWidth = 0.26;
      c.strokeRect(0.05, 0.05, w - 0.1, h - 0.1);
    },
    false,
  );

/** Colour for a carved panel: the ground between the leaves is stained dark. */
export const carvingStain = (drawing: CanvasTexture) => {
  const source = drawing.image as HTMLCanvasElement;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#4b1d19';
  c.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 260; i++) {
    // Long grain, so the smooth field reads as the same plank
    const y = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    const dark = Math.sin(i * 7.7) > -0.2;
    c.strokeStyle = dark ? 'rgba(20,4,6,.2)' : 'rgba(150,62,44,.16)';
    c.lineWidth = 1 + (i % 5);
    c.beginPath();
    c.moveTo(0, y * canvas.height);
    c.bezierCurveTo(canvas.width * 0.3, y * canvas.height + Math.sin(i) * 16, canvas.width * 0.6, y * canvas.height - Math.cos(i) * 18, canvas.width, y * canvas.height + Math.sin(i * 3) * 8);
    c.stroke();
  }
  c.globalCompositeOperation = 'multiply';
  c.drawImage(source, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
};

/**
 * The grooves, rim to label. Given the meditation's loudness, louder passages
 * are cut wider and catch more light, so this pressing really is this recording.
 */
export function grooves(rim: number, leadIn: number, runOut: number, label: number) {
  const n = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = n;
  const c = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = 8;
  const cut = (levels: Uint8Array | null) => {
    const img = c.createImageData(2, n);
    for (let y = 0; y < n; y++) {
      // Row 0 is the rim.
      const r = rim - ((rim - label) * (y + 0.5)) / n;
      const t = (leadIn - r) / (leadIn - runOut);
      const cutHere = t > 0 && t < 1;
      let loud = 0.5;
      if (levels && cutHere) {
        const from = Math.floor(t * levels.length);
        const to = Math.min(levels.length, from + 24);
        let sum = 0;
        for (let i = from; i < to; i++) sum += levels[i]!;
        loud = sum / (to - from) / 255;
      }
      const jitter = (Math.sin(y * 91.7) + Math.sin(y * 37.3)) * 0.02;
      const rough = cutHere ? 0.26 + loud * 0.42 + jitter : 0.16;
      for (let x = 0; x < 2; x++) {
        const i = (y * 2 + x) * 4;
        img.data[i] = img.data[i + 2] = 0;
        img.data[i + 1] = Math.round(255 * rough);
        img.data[i + 3] = 255;
      }
    }
    c.putImageData(img, 0, 0);
    texture.needsUpdate = true;
  };
  cut(null);
  return { texture, cut };
}

/** A soft round glow for the horn's throat. */
export const ember = () =>
  print(1, 1, 128, (c) => {
    const g = c.createRadialGradient(0.5, 0.5, 0, 0.5, 0.5, 0.5);
    g.addColorStop(0, 'rgba(255,214,150,1)');
    g.addColorStop(0.4, 'rgba(255,150,60,.55)');
    g.addColorStop(1, 'rgba(255,110,20,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 1, 1);
  }).texture;
