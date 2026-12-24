import { ShaderChunk } from 'three';

const original = ShaderChunk.shadowmap_pars_fragment;

/**
 * Swaps three's fixed five-tap shadow filter for one that hardens at contact and
 * softens with distance, the way window light does. It probes how far the blocker
 * is by re-testing the same texel at increasing depth offsets, then sizes the
 * filter to match.
 */
export function installWindowShadows(taps: number, depthPerCm: number) {
  const start = 'vec2 texelSize = vec2( 1.0 ) / shadowMapSize;';
  const end = ') * 0.2;';
  const src = original;
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  if (a < 0 || b < 0) return; // A future three.js changed the chunk; its own filter still works.
  ShaderChunk.shadowmap_pars_fragment =
    src.slice(0, a) +
    /* glsl */ `
    vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
    float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
    float depthPerCm = ${depthPerCm.toFixed(6)};
    float reach = 0.0;
    float hits = 0.0;
    for ( int i = 0; i < 6; i ++ ) {
      float gap = 0.4 + float( i ) * 3.2;
      vec2 o = vogelDiskSample( i, 6, phi ) * ( 2.0 + gap * 0.6 ) * texelSize;
      float blocked = 1.0 - texture( shadowMap, vec3( shadowCoord.xy + o, shadowCoord.z - gap * depthPerCm ) );
      reach += blocked * gap;
      hits += blocked;
    }
    reach = hits > 0.0 ? reach / hits : 0.0;
    float spread = clamp( 0.9 + reach * 1.15, 0.9, 11.0 ) * shadowRadius;
    shadow = 0.0;
    for ( int i = 0; i < SHADOW_TAPS; i ++ ) {
      shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, SHADOW_TAPS, phi ) * spread * texelSize, shadowCoord.z ) );
    }
    shadow /= float( SHADOW_TAPS );` +
    src.slice(b + end.length);
  ShaderChunk.shadowmap_pars_fragment = `#define SHADOW_TAPS ${taps}\n${ShaderChunk.shadowmap_pars_fragment}`;
}
