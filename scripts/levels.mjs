// Reads the meditation and writes its loudness, ten samples a second, one byte each.
// The horn's glow and the record's grooves follow this file instead of a live analyser, because routing the
// audio through Web Audio stops playback on iOS as soon as the phone locks.
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';

const SRC = process.argv[2] ?? 'src/audio/guided-gratitude-meditation.m4a';
const OUT = 'src/audio/levels.bin';
const RATE = 8000;
const PER_SECOND = 10;
const HOP = RATE / PER_SECOND;

const ff = spawn('ffmpeg', ['-v', 'error', '-i', SRC, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-']);
const chunks = [];
ff.stdout.on('data', (c) => chunks.push(c));
ff.stderr.pipe(process.stderr);
await new Promise((ok, fail) => ff.on('close', (code) => (code ? fail(new Error(`ffmpeg ${code}`)) : ok())));

const raw = Buffer.concat(chunks);
const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
const out = new Uint8Array(Math.ceil(pcm.length / HOP));
for (let i = 0; i < out.length; i++) {
  let sum = 0;
  const end = Math.min(pcm.length, (i + 1) * HOP);
  for (let j = i * HOP; j < end; j++) sum += (pcm[j] / 32768) ** 2;
  const db = 10 * Math.log10(sum / HOP + 1e-9);
  // -46 dBFS is dark, -8 dBFS is full glow.
  out[i] = Math.round(255 * Math.min(1, Math.max(0, (db + 46) / 38)));
}
await writeFile(OUT, out);
const mean = out.reduce((a, b) => a + b, 0) / out.length;
console.log(`${OUT}: ${out.length} samples, mean ${mean.toFixed(0)}, max ${Math.max(...out)}`);
