import { describe, expect, it } from 'vitest';
import { ARM, RECORD, angleDelta, grooveRadius, needlePoint, secondsFromTurn } from './record';

describe('record', () => {
  it('keeps the needle on its groove from the rim to the label', () => {
    for (const p of [0, 0.2, 0.5, 0.8, 1]) {
      const n = needlePoint(p);
      expect(Math.hypot(n.x - ARM.spindle.x, n.z - ARM.spindle.z)).toBeCloseTo(grooveRadius(p), 9);
    }
  });

  it('starts inside the rim and stops short of the label', () => {
    expect(grooveRadius(0)).toBeLessThan(RECORD.radius);
    expect(grooveRadius(1)).toBeGreaterThan(RECORD.label);
    expect(grooveRadius(-3)).toBe(grooveRadius(0));
    expect(grooveRadius(3)).toBe(grooveRadius(1));
  });

  it('takes the short way round when a drag crosses the seam', () => {
    expect(angleDelta(3.1, -3.1)).toBeCloseTo(Math.PI * 2 - 6.2);
    expect(angleDelta(-3.1, 3.1)).toBeCloseTo(6.2 - Math.PI * 2);
  });

  it('moves forward for a clockwise turn', () => {
    expect(secondsFromTurn(Math.PI * 2)).toBe(RECORD.secondsPerTurn);
    expect(secondsFromTurn(-Math.PI)).toBe(-RECORD.secondsPerTurn / 2);
  });
});
