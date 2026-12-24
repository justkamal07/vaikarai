import { Color, Vector3 } from 'three';

/**
 * The room from vaikarai, the last watch of the night, to full morning.
 * Playback position walks along this line, so the record brings the sun up.
 */
interface Hour {
  at: number;
  sun: string;
  sunPower: number;
  sky: string;
  ground: string;
  fill: number;
  reflect: number;
  /** Direction towards the sun. It climbs and swings round as it goes. */
  from: [number, number, number];
  /** What the top and bottom edges of the picture look like on a phone, measured from renders. */
  top: string;
  bottom: string;
}

/** When the room turns from night to day, as a share of the record. */
export const FIRST_LIGHT = 0.42;

const HOURS: Hour[] = [
  { at: 0.0, sun: '#6f9bff', sunPower: 0.42, sky: '#2f55b8', ground: '#101d48', fill: 0.3, reflect: 0.08, from: [1.0, 0.52, 0.86], top: '#392f2e', bottom: '#292038' },
  { at: 0.3, sun: '#8f9df0', sunPower: 0.7, sky: '#566cc0', ground: '#28305c', fill: 0.44, reflect: 0.12, from: [1.0, 0.5, 0.86], top: '#4e4647', bottom: '#37344c' },
  // The sun clears the horizon. This stretch is short on purpose: the room passes
  // quickly through the mid-greys where neither pale nor dark text reads well.
  { at: FIRST_LIGHT - 0.03, sun: '#c5a0d8', sunPower: 0.86, sky: '#7a7bbc', ground: '#443f62', fill: 0.48, reflect: 0.15, from: [1.0, 0.5, 0.86], top: '#5e5451', bottom: '#4c4151' },
  { at: FIRST_LIGHT + 0.035, sun: '#ffb39a', sunPower: 2.6, sky: '#b3a9c8', ground: '#7a6672', fill: 1.12, reflect: 0.34, from: [1.0, 0.53, 0.86], top: '#a39389', bottom: '#9c8787' },
  { at: 0.74, sun: '#ffd2a4', sunPower: 3.5, sky: '#d2cace', ground: '#ac967e', fill: 0.98, reflect: 0.54, from: [0.98, 0.66, 0.88], top: '#cbb9a4', bottom: '#beac9b' },
  { at: 1.0, sun: '#fff5e9', sunPower: 4.1, sky: '#e6e7ea', ground: '#c9bfb1', fill: 0.86, reflect: 0.78, from: [0.92, 0.8, 0.9], top: '#e9dac4', bottom: '#d8cfc2' },
];

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Blends two screen colours as the eye sees them, not as light adds. */
function blend(from: string, to: string, k: number): string {
  const b = channels(to);
  return `#${channels(from).map((a, i) => Math.round(a + (b[i]! - a) * k).toString(16).padStart(2, '0')).join('')}`;
}

export class Daylight {
  readonly sun = new Color();
  readonly sky = new Color();
  readonly ground = new Color();
  readonly from = new Vector3();
  sunPower = 0;
  fill = 0;
  reflect = 0;
  top = '';
  bottom = '';
  private readonly a = new Color();
  private readonly b = new Color();
  private readonly v = new Vector3();

  at(t: number): this {
    const p = Math.min(1, Math.max(0, t));
    let i = 0;
    while (i < HOURS.length - 2 && HOURS[i + 1]!.at < p) i++;
    const lo = HOURS[i]!;
    const hi = HOURS[i + 1]!;
    const f = (p - lo.at) / (hi.at - lo.at);
    const k = f * f * (3 - 2 * f);
    const mix = (x: number, y: number) => x + (y - x) * k;
    this.sun.copy(this.a.set(lo.sun)).lerp(this.b.set(hi.sun), k);
    this.sky.copy(this.a.set(lo.sky)).lerp(this.b.set(hi.sky), k);
    this.ground.copy(this.a.set(lo.ground)).lerp(this.b.set(hi.ground), k);
    this.from.set(...lo.from).lerp(this.v.set(...hi.from), k).normalize();
    this.sunPower = mix(lo.sunPower, hi.sunPower);
    this.fill = mix(lo.fill, hi.fill);
    this.reflect = mix(lo.reflect, hi.reflect);
    this.top = blend(lo.top, hi.top, k);
    this.bottom = blend(lo.bottom, hi.bottom, k);
    return this;
  }
}
