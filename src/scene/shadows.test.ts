import { ShaderChunk } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { installWindowShadows } from './shadows';

const untouched = ShaderChunk.shadowmap_pars_fragment;
const balanced = (s: string) => [s.match(/^\s*#if/gm)?.length, s.match(/^\s*#endif/gm)?.length];

// The patch steps aside quietly when three.js changes its shader, so an upgrade
// that loses the soft window shadows should fail here instead of on screen.
describe('window shadows', () => {
  afterEach(() => {
    ShaderChunk.shadowmap_pars_fragment = untouched;
  });

  for (const compare of [true, false]) {
    it(`replaces three's filter ${compare ? 'with' : 'without'} depth comparison`, () => {
      installWindowShadows(14, 0.01, compare);
      const chunk = ShaderChunk.shadowmap_pars_fragment;
      expect(chunk).toContain('#define SHADOW_TAPS 14');
      expect(chunk).toContain('shadow /= float( SHADOW_TAPS );');
      const [opens, closes] = balanced(chunk);
      expect(opens).toBe(closes);
      if (!compare) expect(chunk).toMatch(/#if 1\s+(\/\/.*\s+)*float interleavedGradientNoise/);
    });
  }
});
