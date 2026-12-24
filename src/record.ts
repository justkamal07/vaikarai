/**
 * The record and the arm that reads it. The needle walks from the rim to the
 * label as the meditation plays, so the arm is the progress bar.
 * Centimetres throughout, in the cabinet's own space.
 */
export const RECORD = {
  radius: 4.6,
  /** First and last groove. */
  leadIn: 4.32,
  runOut: 2.02,
  label: 1.72,
  /** Talking-book speed. Slow enough to breathe with, and right for a 27-minute side. */
  rpm: 16 + 2 / 3,
  /** Turning the record by hand is geared so one turn moves this many seconds. */
  secondsPerTurn: 45,
} as const;

export const ARM = {
  length: 6.6,
  pivot: { x: -4.7, z: -5.0 },
  spindle: { x: 0.4, z: 0.6 },
} as const;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const grooveRadius = (progress: number) =>
  RECORD.leadIn - (RECORD.leadIn - RECORD.runOut) * clamp01(progress);

/** The arm's turn about its pivot that puts the needle on this groove. */
export function armAngle(progress: number): number {
  const dx = ARM.spindle.x - ARM.pivot.x;
  const dz = ARM.spindle.z - ARM.pivot.z;
  const reach = Math.hypot(dx, dz);
  const r = grooveRadius(progress);
  const off = Math.acos((ARM.length ** 2 + reach ** 2 - r ** 2) / (2 * ARM.length * reach));
  return -(Math.atan2(dz, dx) - off);
}

/** Where the needle touches, for checking the geometry above. */
export function needlePoint(progress: number) {
  const a = armAngle(progress);
  return { x: ARM.pivot.x + Math.cos(a) * ARM.length, z: ARM.pivot.z - Math.sin(a) * ARM.length };
}

/** Shortest signed distance between two angles, so a drag across ±π stays smooth. */
export function angleDelta(from: number, to: number): number {
  const d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) return d - Math.PI * 2;
  if (d < -Math.PI) return d + Math.PI * 2;
  return d;
}

/** Records turn clockwise, so clockwise by hand moves forward. */
export const secondsFromTurn = (clockwise: number) => (clockwise / (Math.PI * 2)) * RECORD.secondsPerTurn;
